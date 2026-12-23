import numpy as np
import pytest

from ear_coach import levels

RATE = 8000


def tone(seconds, level):
    """A steady stereo tone whose loudness reads as `level`."""
    wave = np.sin(2 * np.pi * 220 * np.arange(round(seconds * RATE)) / RATE) * level * np.sqrt(2)
    return np.column_stack([wave, wave])


def silence(seconds):
    return np.zeros((round(seconds * RATE), 2))


def test_loudness_is_read_one_stretch_at_a_time():
    audio = np.vstack([tone(1.0, 0.2), silence(1.0)])
    assert levels.loudness(audio, RATE, 1.0) == pytest.approx([0.2, 0.0], abs=1e-3)
    assert len(levels.loudness(silence(0.1), RATE, 1.0)) == 0


def test_instrument_is_heard_only_while_it_is_audible_and_part_of_the_mix():
    solo = np.vstack([tone(4.0, 0.1), silence(4.0), tone(4.0, 0.1), tone(4.0, 0.005)])
    band = np.vstack([silence(8.0), tone(4.0, 0.9), silence(4.0)])
    # heard alone for 4 s, silent for 4 s, drowned out for 4 s, then too faint for 4 s
    assert levels.heard_seconds(solo, solo + band, RATE) == pytest.approx(4.0)


def test_short_or_passing_sound_is_not_an_instrument_in_the_song():
    assert levels.is_in_the_song(30.0, 200.0)
    assert not levels.is_in_the_song(2.0, 20.0)  # under three seconds
    assert not levels.is_in_the_song(10.0, 600.0)  # under three percent of a long song


def test_beside_a_soloist_an_instrument_must_play_more_of_the_song_to_count():
    assert levels.is_in_the_song(10.0, 200.0)
    assert not levels.is_in_the_song(10.0, 200.0, beside_a_solo=True)
    assert levels.is_in_the_song(50.0, 200.0, beside_a_solo=True)


def test_one_instrument_with_nearly_all_the_energy_plays_alone():
    assert levels.plays_alone([92.0, 2.0, 1.0, 0.0])
    assert not levels.plays_alone([60.0, 30.0, 10.0])
    assert not levels.plays_alone([0.0, 0.0]) and not levels.plays_alone([])


def test_peak_is_the_loudest_moments_and_ignores_a_single_click():
    audio = np.vstack([tone(20.0, 0.1), tone(20.0, 0.3)])
    audio[100] = 1.0
    assert levels.peak(audio, RATE) == pytest.approx(0.3, abs=0.01)
    assert levels.peak(silence(0.01), RATE) == 0.0


def test_map_levels_run_from_silence_to_the_tracks_own_loudest():
    half = 0.3 * 10 ** (-18 / 20)  # 18 dB down is half way on the map
    audio = np.vstack([tone(1.0, 0.3), tone(1.0, half), silence(1.0)])
    shown = levels.map_levels(audio, RATE, 0.3)
    assert len(shown) == 3 * levels.MAP_RATE
    assert (shown[0], shown[levels.MAP_RATE + 1], shown[-1]) == (99, 50, 0)
    assert levels.map_levels(audio, RATE, 0.0) == [0] * len(shown)
