"""The two models this app separates with, and how a recording is run through one of them.

Both are BS-Roformers: they listen to a few seconds at a time and return one recording per instrument
they know. Their weights are downloaded once into the models folder.
"""

import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np

FOLDER = Path(__file__).resolve().parents[2] / "models"
RATE = 44100
BANDS = (2,) * 24 + (4,) * 12 + (12,) * 8 + (24,) * 8 + (48,) * 8 + (128, 129)  # how both models split the pitch range
FADE = 10  # a window hands over to the next across a tenth of its length
DOWNLOAD_PIECE = 1 << 20

Heard = Callable[[float], None]
Sounds = dict[str, np.ndarray]


@dataclass(frozen=True)
class Model:
    file: str
    url: str
    hears: tuple[str, ...]  # the instruments it returns, in its order
    window: int  # samples it listens to at a time. It moves on by half of that, so every moment is heard twice
    widening: int  # how much wider the layers that pick an instrument out are than the rest of the network

    @property
    def weights(self) -> Path:
        return FOLDER / self.file

    @property
    def step(self) -> int:
        return self.window // 2


# BS-Roformer SW: vocals, drums, bass, guitar, piano and the rest. About 700 MB.
BAND = Model(
    file="bs_roformer_sw.ckpt",
    url="https://huggingface.co/enerjazzer/BS-ROFO-SW-Fixed/resolve/main/BS-Rofo-SW-Fixed.ckpt",
    hears=("bass", "drums", "other", "vocals", "guitar", "piano"),
    window=588800,
    widening=4,
)
MEGA_HEARS = (
    "accordion", "acoustic-guitar", "back-vocal", "banjo", "bass", "bassoon", "bells", "bowed_strings", "brass",
    "cello", "clarinet", "congas", "digital-piano", "dobro", "double-bass", "drums", "electric-guitar", "flute",
    "french-horn", "glockenspiel", "guitar", "harmonica", "harp", "harpsichord", "hh", "keys", "kick", "lead-vocal",
    "mandolin", "marimba", "oboe", "organ", "percussion", "piano", "saxophone", "sitar", "snare", "strings", "synth",
    "tambourine", "timpani", "toms", "triangle", "trombone", "trumpet", "tuba", "ukulele", "viola", "violin", "vocal",
    "wind", "wind-chimes", "woodwind",
)  # fmt: skip
# MVSep Mega 53 by Roman Solovyev (ZFTurbo): 53 instruments, used for the orchestra families. About 1.4 GB.
ORCHESTRA = Model(
    file="mvsep_mega_53_stems_v1.ckpt",
    url="https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/download/v1.0.21/mvsep_mega_model_bs_roformer_53_stems_v1.ckpt",
    hears=MEGA_HEARS,
    window=882000,
    widening=2,
)


def fetch(model: Model, heard: Heard = lambda share: None) -> Path:
    """Downloads a model's weights once. They appear under their name only when all of them have arrived."""
    target = model.weights
    if target.exists():
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(f"{target.name}.part")
    with urllib.request.urlopen(model.url) as response, partial.open("wb") as file:
        size = int(response.headers.get("Content-Length") or 0)
        while piece := response.read(DOWNLOAD_PIECE):
            file.write(piece)
            if size:
                heard(file.tell() / size)
    partial.rename(target)
    return target


def windows(length: int, step: int) -> list[int]:
    """Where each window the model listens to starts."""
    return list(range(0, max(length, 1), step))


def weight(start: int, length: int, model: Model) -> np.ndarray:
    """How much a window counts along its length: it fades in and out, except at the ends of the song."""
    size = model.window // FADE
    fade = np.linspace(0.0, 1.0, size, dtype=np.float32)
    window = np.ones(model.window, dtype=np.float32)
    if start > 0:
        window[:size] = fade
    if start + model.step < length:
        window[-size:] = fade[::-1]
    return window


def separate(model: Model, track: np.ndarray, wanted: list[str], device: str, heard: Heard = lambda share: None) -> Sounds:
    """What the model hears of each instrument it is asked for, as (samples, channels) like the track."""
    import torch

    network = _load(model, wanted, device)
    mix = torch.from_numpy(np.ascontiguousarray(track.T, dtype=np.float32))
    border = model.window - model.step
    padded = mix.shape[-1] > 2 * border
    if padded:  # the model is unsure at the edges of what it hears, so the song gets a mirrored lead-in and tail
        mix = torch.nn.functional.pad(mix, (border, border), mode="reflect")
    length = mix.shape[-1]
    result = torch.zeros((len(wanted), *mix.shape))
    counted = torch.zeros(length)
    starts = windows(length, model.step)
    with torch.no_grad():
        for done, start in enumerate(starts):
            part = mix[:, start : start + model.window]
            size = part.shape[-1]
            filler = "reflect" if size > model.window // 2 else "constant"
            part = torch.nn.functional.pad(part, (0, model.window - size), mode=filler)
            found = network(part.unsqueeze(0).to(device))[0].float().cpu()
            counts = torch.from_numpy(weight(start, length, model))[:size]
            result[..., start : start + size] += found[..., :size] * counts
            counted[start : start + size] += counts
            heard((done + 1) / len(starts))
    result = (result / counted).nan_to_num_()
    if padded:
        result = result[..., border:-border]
    return {name: result[index].numpy().T for index, name in enumerate(wanted)}


def _load(model: Model, wanted: list[str], device: str):
    """The network with only the instruments that are asked for, which saves the work of the others."""
    import torch

    from ear_coach.roformer.bs_roformer import BSRoformer

    network = BSRoformer(
        dim=256, depth=12, stereo=True, num_stems=len(model.hears), time_transformer_depth=1, freq_transformer_depth=1,
        linear_transformer_depth=0, freqs_per_bands=BANDS, dim_head=64, heads=8, flash_attn=True, dim_freqs_in=1025,
        stft_n_fft=2048, stft_hop_length=512, stft_win_length=2048, mask_estimator_depth=2,
        mlp_expansion_factor=model.widening,
    )  # fmt: skip
    saved = torch.load(model.weights, map_location="cpu", weights_only=True)
    network.load_state_dict(saved.get("state_dict", saved.get("state", saved)))
    network.mask_estimators = torch.nn.ModuleList(network.mask_estimators[model.hears.index(name)] for name in wanted)
    return network.to(device).eval()


def report(share: float, most: int = 100) -> None:
    """Prints how far a separation is the way Demucs does, for the program that started it to read."""
    import sys

    print(f"{round(most * share)}%|", file=sys.stderr, flush=True)
