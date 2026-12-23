import numpy as np

from ear_coach import models, orchestra

RATE = 44100


def tone(pitch, level, seconds=1.0):
    wave = np.sin(2 * np.pi * pitch * np.arange(round(seconds * RATE)) / RATE) * level
    return np.column_stack([wave, wave]).astype("float32")


def level(sound):
    return float(np.sqrt(np.mean(sound.astype(np.float64) ** 2)))


def test_shared_tracks_add_up_to_the_track_they_came_from():
    low, high, hiss = tone(220, 0.3), tone(1760, 0.2), tone(6000, 0.05)
    shared = orchestra.share(low + high + hiss, {"strings": low, "winds": high})
    assert sorted(shared) == ["other", "strings", "winds"]
    assert np.abs(sum(shared.values()) - (low + high + hiss)).max() < 1e-4


def test_each_family_gets_what_it_claims_and_the_rest_keeps_what_no_one_does():
    low, high, hiss = tone(220, 0.3), tone(1760, 0.2), tone(6000, 0.05)
    shared = orchestra.share(low + high + hiss, {"strings": low, "winds": high})
    assert level(shared["strings"] - low) < 0.02 * level(low)
    assert level(shared["winds"] - high) < 0.02 * level(high)
    assert level(shared["other"] - hiss) < 0.1 * level(hiss)


def test_estimate_that_claims_too_much_cannot_get_more_than_is_there():
    low = tone(220, 0.3)
    shared = orchestra.share(low, {"strings": 3 * low, "winds": np.zeros_like(low)})
    assert 0.5 * level(low) < level(shared["strings"]) <= level(low) and level(shared["winds"]) < 1e-4


def test_estimate_of_another_length_is_fitted_to_the_track():
    low = tone(220, 0.3)
    shared = orchestra.share(low, {"strings": low[:-500]})
    assert shared["strings"].shape == low.shape


def test_families_are_made_of_the_instruments_the_model_hears():
    one = np.ones((4, 2), dtype="float32")
    heard = {"strings": one, "bass": 2 * one, "woodwind": 3 * one, "brass": 4 * one}
    found = orchestra.families(heard)
    assert {name: float(sound[0, 0]) for name, sound in found.items()} == {"strings": 3.0, "winds": 3.0, "brass": 4.0}
    assert all(name in models.ORCHESTRA.hears for names in orchestra.FAMILIES.values() for name in names)
