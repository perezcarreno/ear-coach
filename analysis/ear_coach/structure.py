"""Splits a song into sections and marks which sections sound alike.

The labels are letters, not names: the audio tells us that two parts match, not which one is the chorus.
"""

from pathlib import Path

import librosa
import numpy as np
from sklearn.cluster import KMeans

SR = 22050
HOP = 512
SECONDS_PER_SECTION = 22  # sets how many sections to look for
MIN_SECTIONS, MAX_SECTIONS = 2, 10
MAX_KINDS = 4  # how many different-sounding kinds of section to tell apart
BEATS_PER_BAR = 4


def find_sections(mix: Path, beats: list[float], duration: float) -> list[dict]:
    """Sections as {start, end, label}, covering the whole song."""
    if len(beats) < 4 * MIN_SECTIONS:
        return [{"start": 0.0, "end": round(duration, 3), "label": "A"}]
    features = _beat_features(mix, beats)
    count = int(np.clip(round(duration / SECONDS_PER_SECTION), MIN_SECTIONS, MAX_SECTIONS))
    count = min(count, features.shape[1] // BEATS_PER_BAR)
    starts = [int(index) for index in librosa.segment.agglomerative(features, count)]
    kinds = _kinds(features, starts)
    edges = [0.0, *(beats[index] for index in starts[1:]), duration]
    return [
        {"start": round(start, 3), "end": round(end, 3), "label": label}
        for start, end, label in zip(edges, edges[1:], letters(kinds))
    ]


def _beat_features(mix: Path, beats: list[float]) -> np.ndarray:
    """Harmony and tone color averaged over each beat."""
    audio, _ = librosa.load(mix, sr=SR, mono=True)
    chroma = librosa.feature.chroma_cqt(y=audio, sr=SR, hop_length=HOP)
    tone = librosa.feature.mfcc(y=audio, sr=SR, hop_length=HOP, n_mfcc=13)
    stacked = np.vstack([librosa.util.normalize(chroma, axis=1), librosa.util.normalize(tone, axis=1)])
    frames = librosa.time_to_frames(beats, sr=SR, hop_length=HOP)
    return librosa.util.sync(stacked, frames, aggregate=np.median)


def _kinds(features: np.ndarray, starts: list[int]) -> list[int]:
    """Groups sections that sound alike. Returns one group number per section."""
    ends = [*starts[1:], features.shape[1]]
    means = np.array([features[:, start:end].mean(axis=1) for start, end in zip(starts, ends)])
    groups = min(MAX_KINDS, len(starts))
    return [int(kind) for kind in KMeans(n_clusters=groups, n_init=10, random_state=0).fit_predict(means)]


def letters(kinds: list[int]) -> list[str]:
    """A for the first kind heard, B for the next new one, and so on."""
    seen: dict[int, str] = {}
    for kind in kinds:
        seen.setdefault(kind, chr(ord("A") + len(seen)))
    return [seen[kind] for kind in kinds]
