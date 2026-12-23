"""Measures how loud each separated instrument is through a song, and tells which ones are really in it.

Separation always returns every instrument it knows, and the ones a song does not have come back as
faint leftovers of the others. Those are the tracks this module weeds out.
"""

import numpy as np

MAP_RATE = 4  # loudness readings a second kept for the song map
METER_SECONDS = 0.05  # the stretch of sound a live meter looks at
HEARD_SECONDS = 0.5  # the stretch used to decide whether an instrument is playing
AUDIBLE = 0.01  # about -40 dB. Anything quieter does not count as playing
PART_OF_THE_MIX = 0.25  # and neither does a sound under a quarter of the level of the whole song at that moment
LEAST_SHARE = 0.03  # an instrument is in the song when it plays for this share of it
LEAST_SECONDS = 3.0  # and for at least this long
ALONE = 0.85  # an instrument with this share of a recording's energy is playing more or less alone
LEAST_SHARE_BESIDE_A_SOLO = 0.2  # and what gets filed under other instruments is then mostly pieces of it
WORTH_SPLITTING = 0.2  # unnamed instruments heard for this share of a song are worth a second, slower look
LOUDEST = 99.5  # the percentile of a track's meter readings taken as its loudest, so one click does not set it
RANGE_DB = 36.0  # how far below its loudest a track still shows on the map


def loudness(audio: np.ndarray, rate: int, seconds: float) -> np.ndarray:
    """The level of each stretch of `seconds`, as the root mean square over all channels."""
    size = max(1, round(rate * seconds))
    power = (audio.astype(np.float64) ** 2).mean(axis=1)
    whole = len(power) // size
    if not whole:
        return np.zeros(0)
    return np.sqrt(power[: whole * size].reshape(whole, size).mean(axis=1))


def heard_seconds(track: np.ndarray, mix: np.ndarray, rate: int) -> float:
    """How long the track is audible and a real part of what the whole song sounds like at that moment."""
    own, whole = loudness(track, rate, HEARD_SECONDS), loudness(mix, rate, HEARD_SECONDS)
    playing = (own > AUDIBLE) & (own > PART_OF_THE_MIX * whole)
    return float(playing.sum() * HEARD_SECONDS)


def is_in_the_song(heard: float, duration: float, beside_a_solo: bool = False) -> bool:
    """Whether an instrument heard for this long counts as part of the song. The bar is higher beside a soloist."""
    share = LEAST_SHARE_BESIDE_A_SOLO if beside_a_solo else LEAST_SHARE
    return heard >= max(LEAST_SECONDS, share * duration)


def is_worth_splitting(heard: float, duration: float) -> bool:
    """Whether the instruments no one could name play for enough of the song to be told apart."""
    return duration > 0 and heard >= WORTH_SPLITTING * duration


def plays_alone(energies: list[float]) -> bool:
    """Whether one instrument makes up nearly all of the recording, as in a piano piece or a song for one voice."""
    return max(energies, default=0.0) >= ALONE * sum(energies) > 0


def peak(audio: np.ndarray, rate: int) -> float:
    """The level of the track's loudest moments, as a live meter would read them."""
    readings = loudness(audio, rate, METER_SECONDS)
    return float(np.percentile(readings, LOUDEST)) if len(readings) else 0.0


def map_levels(audio: np.ndarray, rate: int, loudest: float) -> list[int]:
    """The track's level through the song for the map: 0 when silent, 99 at its own loudest."""
    readings = loudness(audio, rate, 1 / MAP_RATE)
    if loudest <= 0 or not len(readings):
        return [0] * len(readings)
    below = 20 * np.log10(np.maximum(readings, 1e-9) / loudest)
    return [int(level) for level in np.round(99 * np.clip(1 + below / RANGE_DB, 0, 1))]
