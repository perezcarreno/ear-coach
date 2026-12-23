"""Analyzes one song: separates the instruments, measures each one and writes everything the app needs.

Usage: uv run python -m ear_coach.pipeline "../songs/My Song.mp3"
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

from ear_coach import band, levels, models, orchestra
from ear_coach.progress import (
    BEAT,
    FETCHING,
    GETTING,
    LISTENING,
    ORCHESTRA,
    READING,
    SECTIONS,
    SEPARATING,
    Progress,
    load_paces,
    save_paces,
)
from ear_coach.structure import find_sections

ROOT = Path(__file__).resolve().parents[2]
LIBRARY = ROOT / "library"
PACES = "timings.json"  # in the library: how fast this computer got through each step of earlier songs
DEMUCS = "htdemucs_6s"  # the older, faster model that steps in when the main one cannot run
DEVICES = ("mps", "cpu")
FALLBACK_NOTE = "Separated with the older Demucs model, because the main one could not run on this computer"
SEPARATED = ("vocals", "drums", "bass", "guitar", "piano", "other")  # what the first separation returns
# Every instrument a song can end up with, in the order the mixer shows them, with the name on its strip.
INSTRUMENTS = {
    "vocals": "Vocals",
    "drums": "Drums",
    "bass": "Bass",
    "guitar": "Guitar",
    "piano": "Piano",
    "strings": "Strings",
    "winds": "Woodwinds",
    "brass": "Brass",
    "other": "Other",
}
REST = "other"  # where the sound of an instrument that is not in the song goes, so nothing is lost
# A separation may use this share of the memory the Apple GPU offers. Past it the run fails
# instead of pushing the rest of the computer into swap.
GPU_MEMORY = {"PYTORCH_MPS_HIGH_WATERMARK_RATIO": "0.3", "PYTORCH_MPS_LOW_WATERMARK_RATIO": "0.25"}
STEPS = (READING, SEPARATING, LISTENING, BEAT, SECTIONS)
SR = 22050  # for beat tracking
FEWEST_BEATS = 8  # with fewer than this the drums are missing, and the whole song is tracked instead
FALLBACK_BEAT_SECONDS = 0.5  # 120 beats a minute, for a recording with no pulse to follow
PERCENT = re.compile(rb"(\d+)%\|")  # how Demucs prints how far it is

Heard = Callable[[float], None]
Sounds = dict[str, np.ndarray]


def analyze(song: Path, title: str | None = None, progress: Progress | None = None) -> Path:
    progress = progress or Progress(announce=print)
    folder = LIBRARY / slugify(song.stem)
    progress.plan(STEPS if models.BAND.weights.exists() else (GETTING, *STEPS), load_paces(LIBRARY / PACES))
    with tempfile.TemporaryDirectory() as work:
        if not models.BAND.weights.exists():
            progress.start(GETTING)
            get_model(progress.part)
        progress.start(READING)
        source = Path(work) / "source.wav"
        decode(song, source)
        duration = sf.info(source).duration
        progress.song_lasts(duration)
        progress.start(SEPARATING)
        stems, note = separate(source, Path(work), progress.part)
        progress.start(LISTENING)
        sounds, rate = read_stems(stems)
        tracks = write_tracks(in_the_song(sounds, rate), rate, folder)
        progress.start(BEAT)
        beats = find_beats(stems / "drums.wav", source, duration)
        progress.start(SECTIONS)
        chart = build_chart(title or song.stem, duration, beats, tracks)
        chart["sections"] = find_sections(source, chart["beats"], duration)
        if note:
            chart["note"] = note
        (folder / "song.json").write_text(json.dumps(chart))
        save_paces(LIBRARY / PACES, progress.finish())
        if worth_a_closer_look(chart):
            look_closer(folder, chart, Path(work), progress)
    return folder


def worth_a_closer_look(chart: dict) -> bool:
    """Whether the instruments the first separation could not name are a real part of the song."""
    rest = [track for track in chart["tracks"] if track["id"] == REST]
    return bool(rest) and levels.is_worth_splitting(rest[0]["heard"], chart["duration"])


def look_closer(folder: Path, chart: dict, work: Path, progress: Progress) -> None:
    """
    The second pass: finds the strings, woodwinds and brass in the "other" track. The song can be played
    while it runs. If it fails the song stays as it was, with a note that says why.
    """
    progress.more([ORCHESTRA] if models.ORCHESTRA.weights.exists() else [FETCHING, ORCHESTRA])
    try:
        if not models.ORCHESTRA.weights.exists():
            progress.start(FETCHING)
            models.fetch(models.ORCHESTRA, progress.part)
        progress.start(ORCHESTRA)
        found = work / "orchestra"
        run_orchestra(folder / "stems" / f"{REST}.flac", found, progress.part)
        sounds, rate = read_tracks(folder / "stems", [track["id"] for track in chart["tracks"] if track["id"] != REST])
        sounds.update(read_tracks(found, [*orchestra.FAMILIES, REST])[0])
        chart["tracks"] = write_tracks(in_the_song(sounds, rate), rate, folder)
    except Exception as problem:  # the song is already in the library, and must stay playable
        chart["note"] = f"The strings, woodwinds and brass could not be told apart: {str(problem) or type(problem).__name__}"
    (folder / "song.json").write_text(json.dumps(chart))
    save_paces(LIBRARY / PACES, progress.finish())


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "song"


def decode(song: Path, source: Path) -> None:
    """Decodes the song to WAV once, so every track and anything played later share one timeline."""
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(song), "-ar", "44100", "-ac", "2", str(source)],
        check=True,
    )


def get_model(heard: Heard = lambda share: None) -> None:
    """Downloads the main separation model. Without it, for example offline, the older model steps in later."""
    try:
        models.fetch(models.BAND, heard)
    except OSError:
        pass


def separate(source: Path, work: Path, heard: Heard = lambda share: None) -> tuple[Path, str]:
    """
    Separates the song into one recording per instrument. Returns the folder they are in, and a note
    when the older model had to do it.
    """
    stems = work / "band"
    if models.BAND.weights.exists() and follow(band.command(source, stems, DEVICES[0]), heard, GPU_MEMORY) == 0:
        return stems, ""
    run_demucs(source, str(work), heard)
    return work / DEMUCS / source.stem, FALLBACK_NOTE


def run_demucs(source: Path, out: str, heard: Heard = lambda share: None) -> None:
    """Separates with Demucs on the Apple GPU, or on the CPU when the GPU run fails. `heard` is told how far it is."""
    for device in DEVICES:
        command = [sys.executable, "-m", "demucs", "-n", DEMUCS, "-d", device, "-o", out, str(source)]
        if follow(command, heard) == 0:
            return
    raise RuntimeError(f"Instrument separation failed for {source}")


def run_orchestra(track: Path, out: Path, heard: Heard = lambda share: None) -> None:
    """Runs the second pass on the Apple GPU, or on the CPU when the GPU run fails."""
    for device in DEVICES:
        if follow(orchestra.command(track, out, device), heard, GPU_MEMORY) == 0:
            return
    raise RuntimeError("the orchestra model did not finish")


def follow(command: list[str], heard: Heard, settings: dict[str, str] | None = None) -> int:
    """Runs a separation program and tells `heard` how far it says it is. Returns its exit code."""
    with subprocess.Popen(
        command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env={**os.environ, **(settings or {})}
    ) as run:
        heard(0.0)
        printed = b""
        while chunk := run.stderr.read1(4096):
            printed = printed[-16:] + chunk  # a number can be cut in two between chunks
            share = last_share(printed)
            if share is not None:
                heard(share)
    return run.returncode


def last_share(printed: bytes) -> float | None:
    """How far a separation says it is, from 0 to 1, in a piece of its progress bar. None when the piece has no number."""
    found = PERCENT.findall(printed)
    return min(int(found[-1]), 100) / 100 if found else None


def read_stems(stems: Path) -> tuple[Sounds, int]:
    """The separated recordings by instrument, and their sample rate."""
    sounds = {name: sf.read(stems / f"{name}.wav", dtype="float32", always_2d=True)[0] for name in SEPARATED}
    return sounds, sf.info(stems / f"{REST}.wav").samplerate


def read_tracks(folder: Path, names: list[str]) -> tuple[Sounds, int]:
    """The recordings with these names in a folder, whatever kind of audio file each one is, and their sample rate."""
    files = {name: next(folder.glob(f"{name}.*")) for name in names}
    sounds = {name: sf.read(file, dtype="float32", always_2d=True)[0] for name, file in files.items()}
    return sounds, sf.info(next(iter(files.values()))).samplerate


def in_the_song(sounds: Sounds, rate: int) -> Sounds:
    """
    Only the instruments that are really in the song. The faint leftovers filed under an instrument the
    song does not have are added to the rest, so the tracks together are still the whole recording.
    """
    mix = sum(sounds.values())
    duration = len(mix) / rate
    energy = {name: float(np.square(sound, dtype=np.float64).sum()) for name, sound in sounds.items()}
    solo = levels.plays_alone(list(energy.values()))
    present = lambda sound: levels.is_in_the_song(levels.heard_seconds(sound, mix, rate), duration, solo)
    kept, rest = {}, np.zeros_like(mix)
    for name, sound in sounds.items():
        if name != REST and present(sound):
            kept[name] = sound
        else:
            rest = rest + sound
    if not kept or present(rest):
        return {**kept, REST: rest}
    loudest = max(kept, key=energy.get)
    return {**kept, loudest: kept[loudest] + rest}


def write_tracks(sounds: Sounds, rate: int, folder: Path) -> list[dict]:
    """
    Stores one recording per instrument and returns what the mixer shows of each. Earlier recordings and
    their slowed copies are replaced in one move once the new ones are written, so a song that is being
    played never has half of its tracks.
    """
    fresh = folder / "stems.part"
    shutil.rmtree(fresh, ignore_errors=True)
    fresh.mkdir(parents=True)
    mix = sum(sounds.values())
    tracks = []
    for name in INSTRUMENTS:
        if name not in sounds:
            continue
        sf.write(fresh / f"{name}.flac", sounds[name], rate)
        tracks.append(describe(name, sounds[name], mix, rate))
    for earlier in folder.glob("stems*"):
        if earlier != fresh:
            shutil.rmtree(earlier)
    fresh.rename(folder / "stems")
    return tracks


def describe(name: str, sound: np.ndarray, mix: np.ndarray, rate: int) -> dict:
    loudest = levels.peak(sound, rate)
    return {
        "id": name,
        "name": INSTRUMENTS[name],
        "peak": round(loudest, 5),
        "heard": round(levels.heard_seconds(sound, mix, rate), 1),
        "levels": levels.map_levels(sound, rate, loudest),
    }


def find_beats(drums: Path, mix: Path, duration: float) -> list[float]:
    """Beats from the drums. A song without drums is tracked whole, and one with no pulse gets an even beat."""
    beats = track_beats(drums)
    if len(beats) < FEWEST_BEATS:
        beats = track_beats(mix)
    if len(beats) < FEWEST_BEATS:
        beats = [float(t) for t in np.arange(0.0, duration, FALLBACK_BEAT_SECONDS)]
    return beats


def track_beats(recording: Path) -> list[float]:
    audio, _ = librosa.load(recording, sr=SR, mono=True)
    _, frames = librosa.beat.beat_track(y=audio, sr=SR)
    return [float(t) for t in librosa.frames_to_time(frames, sr=SR)]


def tempo_of(beats: list[float]) -> float:
    """Beats a minute, from the usual gap between two beats."""
    gaps = np.diff(beats)
    return round(60 / float(np.median(gaps)), 1) if len(gaps) else 0.0


def build_chart(title: str, duration: float, beats: list[float], tracks: list[dict]) -> dict:
    return {
        "title": title,
        "duration": round(duration, 3),
        "tempo": tempo_of(beats),
        "beats": [round(beat, 3) for beat in beats if 0 <= beat <= duration],
        "level_rate": levels.MAP_RATE,
        "tracks": tracks,
    }


if __name__ == "__main__":
    print(analyze(Path(sys.argv[1])))
