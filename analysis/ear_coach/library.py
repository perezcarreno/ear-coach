"""The song library on disk: one folder per song with a recording of each instrument and what the mixer shows."""

import json
import shutil
import subprocess
import threading
from pathlib import Path

from ear_coach import pipeline

SPEEDS = (50, 60, 70, 80, 90, 100)  # percent of full speed the player can ask for
_slowing = threading.Lock()  # the mixer asks for every track at once, and they are slowed in one go


class UnknownSong(Exception):
    pass


def folder_of(song_id: str) -> Path:
    folder = pipeline.LIBRARY / song_id
    if song_id != pipeline.slugify(song_id) or not folder.is_dir():
        raise UnknownSong(song_id)
    return folder


def song_ids() -> list[str]:
    if not pipeline.LIBRARY.is_dir():
        return []
    return sorted(path.name for path in pipeline.LIBRARY.iterdir() if path.is_dir())


def summary(song_id: str) -> dict | None:
    """The few facts the library screen lists. None until the song has been analyzed."""
    chart_file = pipeline.LIBRARY / song_id / "song.json"
    if not chart_file.exists():
        return None
    chart = json.loads(chart_file.read_text())
    return {
        "id": song_id,
        "title": chart["title"],
        "duration": chart["duration"],
        "tempo": chart["tempo"],
        "tracks": [track["name"] for track in chart["tracks"]],
        "note": chart.get("note", ""),
    }


def chart(song_id: str) -> dict:
    """Everything the mixer shows of a song: its instruments, beats and sections."""
    return json.loads((folder_of(song_id) / "song.json").read_text())


def delete(song_id: str) -> None:
    shutil.rmtree(folder_of(song_id))


def audio(song_id: str, track: str, speed: int) -> Path:
    """One instrument's recording at this speed, slowed without changing pitch. Slowed copies are kept."""
    folder = folder_of(song_id)
    if speed not in SPEEDS:
        raise ValueError(f"Speed must be one of {SPEEDS}")
    full = folder / "stems" / f"{track}.flac"
    if track != pipeline.slugify(track) or not full.exists():
        raise UnknownSong(f"{song_id}/{track}")
    if speed == 100:
        return full
    with _slowing:
        slowed = folder / f"stems-{speed}"
        if not slowed.is_dir():
            slow(folder / "stems", slowed, speed)
    return slowed / full.name


def slow(stems: Path, slowed: Path, speed: int) -> None:
    """Makes a slowed copy of every track. It appears under its name only once all of it is written."""
    partial = slowed.with_name(f"{slowed.name}.part")
    shutil.rmtree(partial, ignore_errors=True)
    partial.mkdir()
    sources = sorted(stems.glob("*.flac"))
    subprocess.run(stretch_command(sources, [partial / source.name for source in sources], speed), check=True)
    partial.rename(slowed)


def stretch_command(sources: list[Path], targets: list[Path], speed: int) -> list[str]:
    """Stretches every track in one pass with all channels together, so the instruments stay lined up."""
    count = len(sources)
    joined = "".join(f"[{index}:a]" for index in range(count))
    split = "".join(f"[all{index}]" for index in range(count))
    steps = [f"{joined}amerge=inputs={count},rubberband=tempo={speed / 100}:channels=together,asplit={count}{split}"]
    steps += [f"[all{index}]pan=stereo|c0=c{2 * index}|c1=c{2 * index + 1}[out{index}]" for index in range(count)]
    command = ["ffmpeg", "-v", "error", "-y"]
    for source in sources:
        command += ["-i", str(source)]
    command += ["-filter_complex", ";".join(steps)]
    for index, target in enumerate(targets):
        command += ["-map", f"[out{index}]", "-sample_fmt", "s16", str(target)]
    return command
