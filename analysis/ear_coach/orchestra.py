"""Finds the strings, woodwinds and brass inside a song's "other" track.

The first separation leaves every orchestra instrument in one track. This second pass listens to that
track with a model that knows the instrument families, then shares the track out between them so the
families and what is left still add up to it exactly.

It runs as its own program, so the memory it needs is given back when it ends:
    python -m ear_coach.orchestra <other track> <folder for the result> <mps or cpu>
"""

import shutil
import sys
import urllib.request
from collections.abc import Callable
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

MODELS = Path(__file__).resolve().parents[2] / "models"
WEIGHTS = MODELS / "mvsep_mega_53_stems_v1.ckpt"
# MVSep Mega 53 by Roman Solovyev (ZFTurbo): a BS-Roformer that returns 53 instruments. About 1.4 GB.
WEIGHTS_URL = (
    "https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/download/"
    "v1.0.21/mvsep_mega_model_bs_roformer_53_stems_v1.ckpt"
)
# The instruments the model returns, in its order.
KNOWN = (
    "accordion", "acoustic-guitar", "back-vocal", "banjo", "bass", "bassoon", "bells", "bowed_strings", "brass",
    "cello", "clarinet", "congas", "digital-piano", "dobro", "double-bass", "drums", "electric-guitar", "flute",
    "french-horn", "glockenspiel", "guitar", "harmonica", "harp", "harpsichord", "hh", "keys", "kick", "lead-vocal",
    "mandolin", "marimba", "oboe", "organ", "percussion", "piano", "saxophone", "sitar", "snare", "strings", "synth",
    "tambourine", "timpani", "toms", "triangle", "trombone", "trumpet", "tuba", "ukulele", "viola", "violin", "vocal",
    "wind", "wind-chimes", "woodwind",
)  # fmt: skip
# The model's instruments that make up each family. It hears a plucked double bass as "bass".
FAMILIES = {"strings": ("strings", "bass"), "winds": ("woodwind",), "brass": ("brass",)}
REST = "other"
RATE = 44100
WINDOW = 882000  # the model listens to 20 seconds at a time
STEP = WINDOW // 2  # and moves on by half of that, so every moment is heard twice
FADE = WINDOW // 10  # how gently one window hands over to the next
BANDS = (2,) * 24 + (4,) * 12 + (12,) * 8 + (24,) * 8 + (48,) * 8 + (128, 129)  # how the model splits the pitch range
FFT, HOP = 4096, 1024  # for sharing the track out: fine enough in pitch to tell instruments apart
CLAIM = 2.0  # sharing follows the estimates' power, which keeps one family from bleeding into the next
DOWNLOAD_PIECE = 1 << 20

Heard = Callable[[float], None]
Sounds = dict[str, np.ndarray]


def fetch_weights(heard: Heard = lambda share: None, url: str = WEIGHTS_URL, target: Path = WEIGHTS) -> Path:
    """Downloads the model once. It appears under its name only when all of it has arrived."""
    if target.exists():
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(f"{target.name}.part")
    with urllib.request.urlopen(url) as response, partial.open("wb") as file:
        size = int(response.headers.get("Content-Length") or 0)
        while piece := response.read(DOWNLOAD_PIECE):
            file.write(piece)
            if size:
                heard(file.tell() / size)
    partial.rename(target)
    return target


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


def windows(length: int) -> list[int]:
    """Where each window the model listens to starts."""
    return list(range(0, max(length, 1), STEP))


def weight(start: int, length: int) -> np.ndarray:
    """How much a window counts along its length: it fades in and out, except at the ends of the song."""
    fade = np.linspace(0.0, 1.0, FADE, dtype=np.float32)
    window = np.ones(WINDOW, dtype=np.float32)
    if start > 0:
        window[:FADE] = fade
    if start + STEP < length:
        window[-FADE:] = fade[::-1]
    return window


def separate(track: np.ndarray, device: str, heard: Heard = lambda share: None) -> Sounds:
    """What the model hears of each instrument it is asked for, as (samples, channels) like the track."""
    import torch

    wanted = sorted({name for names in FAMILIES.values() for name in names}, key=KNOWN.index)
    model = _load(wanted, device)
    mix = torch.from_numpy(np.ascontiguousarray(track.T, dtype=np.float32))
    border = WINDOW - STEP
    padded = mix.shape[-1] > 2 * border
    if padded:  # the model is unsure at the edges of what it hears, so the song gets a mirrored lead-in and tail
        mix = torch.nn.functional.pad(mix, (border, border), mode="reflect")
    length = mix.shape[-1]
    result = torch.zeros((len(wanted), *mix.shape))
    counted = torch.zeros(length)
    starts = windows(length)
    with torch.no_grad():
        for done, start in enumerate(starts):
            part = mix[:, start : start + WINDOW]
            size = part.shape[-1]
            filler = "reflect" if size > WINDOW // 2 else "constant"
            part = torch.nn.functional.pad(part, (0, WINDOW - size), mode=filler)
            found = model(part.unsqueeze(0).to(device))[0].float().cpu()
            counts = torch.from_numpy(weight(start, length))[:size]
            result[..., start : start + size] += found[..., :size] * counts
            counted[start : start + size] += counts
            heard((done + 1) / len(starts))
    result = (result / counted).nan_to_num_()
    if padded:
        result = result[..., border:-border]
    return {name: result[index].numpy().T for index, name in enumerate(wanted)}


def _load(wanted: list[str], device: str):
    """The model with only the instruments that are asked for, which saves most of its work."""
    import torch

    from ear_coach.roformer.bs_roformer import BSRoformer

    model = BSRoformer(
        dim=256, depth=12, stereo=True, num_stems=len(KNOWN), time_transformer_depth=1, freq_transformer_depth=1,
        linear_transformer_depth=0, freqs_per_bands=BANDS, dim_head=64, heads=8, flash_attn=True, dim_freqs_in=1025,
        stft_n_fft=2048, stft_hop_length=512, stft_win_length=2048, mask_estimator_depth=2, mlp_expansion_factor=2,
    )  # fmt: skip
    saved = torch.load(WEIGHTS, map_location="cpu", weights_only=True)
    model.load_state_dict(saved.get("state_dict", saved.get("state", saved)))
    model.mask_estimators = torch.nn.ModuleList(model.mask_estimators[KNOWN.index(name)] for name in wanted)
    return model.to(device).eval()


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
    if rate != RATE or sound.shape[1] != 2:
        raise ValueError(f"{track} must be stereo at {RATE} Hz")
    report = lambda done: print(f"{round(95 * done)}%|", file=sys.stderr, flush=True)
    shared = share(sound, families(separate(sound, device, report)))
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    for name, part in shared.items():
        sf.write(out / f"{name}.wav", part, rate, subtype="FLOAT")
    print("100%|", file=sys.stderr, flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
