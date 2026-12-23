"""Finds the strings, woodwinds and brass inside a song's "other" track.

The first separation leaves every orchestra instrument in one track. This second pass listens to that
track with a model that knows the instrument families, then shares the track out between them so the
families and what is left still add up to it exactly.

It runs as its own program, so the memory it needs is given back when it ends:
    python -m ear_coach.orchestra <other track> <folder for the result> <mps or cpu>
"""

import shutil
import sys
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

from ear_coach import models
from ear_coach.models import Sounds

# The model's instruments that make up each family. It hears a plucked double bass as "bass".
FAMILIES = {"strings": ("strings", "bass"), "winds": ("woodwind",), "brass": ("brass",)}
REST = "other"
FFT, HOP = 4096, 1024  # for sharing the track out: fine enough in pitch to tell instruments apart
CLAIM = 2.0  # sharing follows the estimates' power, which keeps one family from bleeding into the next


def command(track: Path, out: Path, device: str) -> list[str]:
    return [sys.executable, "-m", "ear_coach.orchestra", str(track), str(out), device]


def share(track: np.ndarray, estimates: Sounds) -> Sounds:
    """
    Shares the track out between the estimates. Each moment of each pitch band goes to the estimates
    in proportion to how strongly they claim it, and to the rest for what none of them claims.
    The result adds up to the track.
    """
    whole = _spectrum(track)
    claims = {name: _spectrum(_fit(sound, len(track))) for name, sound in estimates.items()}
    claims[REST] = whole - sum(claims.values())
    power = {name: np.abs(claim) ** CLAIM for name, claim in claims.items()}
    total = sum(power.values()) + 1e-12
    return {name: _sound(whole * (part / total), len(track)) for name, part in power.items()}


def families(heard_as: Sounds) -> Sounds:
    """Adds the model's instruments up into the families this app shows."""
    return {family: sum(heard_as[name] for name in names) for family, names in FAMILIES.items()}


def _spectrum(sound: np.ndarray) -> np.ndarray:
    return np.stack([librosa.stft(np.ascontiguousarray(channel), n_fft=FFT, hop_length=HOP) for channel in sound.T])


def _sound(spectrum: np.ndarray, length: int) -> np.ndarray:
    channels = [librosa.istft(channel, n_fft=FFT, hop_length=HOP, length=length) for channel in spectrum]
    return np.stack(channels, axis=1).astype(np.float32)


def _fit(sound: np.ndarray, length: int) -> np.ndarray:
    return np.pad(sound, ((0, max(0, length - len(sound))), (0, 0)))[:length]


def main(track: Path, out: Path, device: str) -> None:
    """Writes one recording per family and one of the rest. Progress goes to stderr the way Demucs prints it."""
    sound, rate = sf.read(track, dtype="float32", always_2d=True)
    if rate != models.RATE or sound.shape[1] != 2:
        raise ValueError(f"{track} must be stereo at {models.RATE} Hz")
    wanted = sorted({name for names in FAMILIES.values() for name in names}, key=models.ORCHESTRA.hears.index)
    heard_as = models.separate(models.ORCHESTRA, sound, wanted, device, lambda done: models.report(done, 95))
    shared = share(sound, families(heard_as))
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    for name, part in shared.items():
        sf.write(out / f"{name}.wav", part, rate, subtype="FLOAT")
    models.report(1.0)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
