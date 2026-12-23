"""Separates a song into vocals, drums, bass, guitar, piano and the rest.

It runs as its own program, so the memory it needs is given back when it ends:
    python -m ear_coach.band <song as WAV> <folder for the result> <mps or cpu>
"""

import shutil
import sys
from pathlib import Path

import soundfile as sf

from ear_coach import models


def command(song: Path, out: Path, device: str) -> list[str]:
    return [sys.executable, "-m", "ear_coach.band", str(song), str(out), device]


def main(song: Path, out: Path, device: str) -> None:
    """Writes one recording per instrument. Progress goes to stderr the way Demucs prints it."""
    sound, rate = sf.read(song, dtype="float32", always_2d=True)
    if rate != models.RATE or sound.shape[1] != 2:
        raise ValueError(f"{song} must be stereo at {models.RATE} Hz")
    found = models.separate(models.BAND, sound, list(models.BAND.hears), device, models.report)
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    for name, part in found.items():
        sf.write(out / f"{name}.wav", part, rate, subtype="FLOAT")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
