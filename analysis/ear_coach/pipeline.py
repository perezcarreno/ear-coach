"""Analyzes one song: separates the instruments, measures each one and writes everything the app needs.

Usage: uv run python -m ear_coach.pipeline "../songs/My Song.mp3"
"""

import json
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

from ear_coach import levels
from ear_coach.progress import BEAT, LISTENING, READING, SECTIONS, SEPARATING, Progress, load_paces, save_paces
from ear_coach.structure import find_sections

ROOT = Path(__file__).resolve().parents[2]
LIBRARY = ROOT / "library"
PACES = "timings.json"  # in the library: how fast this computer got through each step of earlier songs
MODEL = "htdemucs_6s"  # the Demucs model that separates the most instruments
DEVICES = ("mps", "cpu")
# Every instrument the separation can return, in the order the mixer shows them, with the name on its strip.
INSTRUMENTS = {"vocals": "Vocals", "drums": "Drums", "bass": "Bass", "guitar": "Guitar", "piano": "Piano", "other": "Other"}
REST = "other"  # where the sound of an instrument that is not in the song goes, so nothing is lost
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
    progress.plan(STEPS, load_paces(LIBRARY / PACES))
    with tempfile.TemporaryDirectory() as work:
        progress.start(READING)
        source = Path(work) / "source.wav"
        decode(song, source)
        duration = sf.info(source).duration
        progress.song_lasts(duration)
        progress.start(SEPARATING)
        run_demucs(source, work, progress.part)
        stems = Path(work) / MODEL / source.stem
        progress.start(LISTENING)
        sounds, rate = read_stems(stems)
        tracks = write_tracks(in_the_song(sounds, rate), rate, folder)
        progress.start(BEAT)
        beats = find_beats(stems / "drums.wav", source, duration)
        progress.start(SECTIONS)
        chart = build_chart(title or song.stem, duration, beats, tracks)
        chart["sections"] = find_sections(source, chart["beats"], duration)
    (folder / "song.json").write_text(json.dumps(chart))
    save_paces(LIBRARY / PACES, progress.finish())
    return folder


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "song"


def decode(song: Path, source: Path) -> None:
    """Decodes the song to WAV once, so every track and anything played later share one timeline."""
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(song), "-ar", "44100", "-ac", "2", str(source)],
        check=True,
    )


def run_demucs(source: Path, out: str, heard: Heard = lambda share: None) -> None:
    """Separates on the Apple GPU, or on the CPU when the GPU run fails. `heard` is told how far it is."""
    for device in DEVICES:
        command = [sys.executable, "-m", "demucs", "-n", MODEL, "-d", device, "-o", out, str(source)]
        with subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE) as run:
            heard(0.0)
            printed = b""
            while chunk := run.stderr.read1(4096):
                printed = printed[-16:] + chunk  # a number can be cut in two between chunks
                share = last_share(printed)
                if share is not None:
                    heard(share)
        if run.returncode == 0:
            return
    raise RuntimeError(f"Instrument separation failed for {source}")


def last_share(printed: bytes) -> float | None:
    """How far Demucs says it is, from 0 to 1, in a piece of its progress bar. None when the piece has no number."""
    found = PERCENT.findall(printed)
    return min(int(found[-1]), 100) / 100 if found else None


def read_stems(stems: Path) -> tuple[Sounds, int]:
    """The separated recordings by instrument, and their sample rate."""
    sounds = {name: sf.read(stems / f"{name}.wav", dtype="float32", always_2d=True)[0] for name in INSTRUMENTS}
    return sounds, sf.info(stems / f"{REST}.wav").samplerate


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
    """Stores one recording per instrument, replacing any earlier analysis, and returns what the mixer shows of each."""
    shutil.rmtree(folder, ignore_errors=True)
    (folder / "stems").mkdir(parents=True)
    mix = sum(sounds.values())
    tracks = []
    for name in INSTRUMENTS:
        if name not in sounds:
            continue
        sf.write(folder / "stems" / f"{name}.flac", sounds[name], rate)
        tracks.append(describe(name, sounds[name], mix, rate))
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
