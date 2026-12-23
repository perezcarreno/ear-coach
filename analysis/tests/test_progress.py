import pytest

from ear_coach import progress
from ear_coach.progress import BEAT, FETCHING, ORCHESTRA, SEPARATING, STEPS, Progress


class Clock:
    def __init__(self):
        self.now = 100.0

    def __call__(self):
        return self.now


@pytest.fixture
def clock():
    return Clock()


def started(clock, steps=(SEPARATING, BEAT), song=100.0, paces=None):
    tracked = Progress(clock=clock)
    tracked.plan(steps, paces)
    tracked.song_lasts(song)
    tracked.start(steps[0])
    return tracked


def expected(step, song=100.0):
    start, pace = STEPS[step]
    return start + pace * song


def test_song_waiting_for_its_turn_has_no_step_yet():
    assert Progress().snapshot() == {"stage": "", "step": 0, "steps": 0, "progress": 0.0, "remaining": None, "slow": False, "playable": False}


def test_time_left_is_unknown_until_the_song_length_is(clock):
    tracked = Progress(clock=clock)
    tracked.plan([SEPARATING, BEAT])
    tracked.start(SEPARATING)
    waiting = {"stage": SEPARATING, "step": 1, "steps": 2, "progress": 0.0, "remaining": None, "slow": False, "playable": False}
    assert tracked.snapshot() == waiting


def test_time_left_counts_this_step_and_the_ones_after_it(clock):
    tracked = started(clock)
    whole = expected(SEPARATING) + expected(BEAT)
    assert tracked.snapshot()["remaining"] == pytest.approx(whole, abs=0.1)
    clock.now += 2.0
    shown = tracked.snapshot()
    assert shown["remaining"] == pytest.approx(whole - 2.0, abs=0.1)
    assert shown["progress"] == pytest.approx(2.0 / whole, abs=0.001)
    tracked.start(BEAT)
    assert (tracked.snapshot()["stage"], tracked.snapshot()["step"]) == (BEAT, 2)
    assert tracked.snapshot()["remaining"] == pytest.approx(expected(BEAT), abs=0.1)


def test_step_that_reports_its_own_progress_is_timed_by_its_own_pace(clock):
    tracked = started(clock, steps=(SEPARATING,))
    whole = expected(SEPARATING)
    clock.now += 8.0  # the model loads, and the guess still stands
    tracked.part(0.0)
    assert tracked.snapshot()["remaining"] == pytest.approx(whole - 8.0, abs=0.1)
    clock.now += 2.0
    tracked.part(0.1)
    clock.now += 10.0
    tracked.part(0.5)  # four tenths in ten seconds, so the other half takes twelve and a half
    assert tracked.snapshot()["remaining"] == pytest.approx(12.5, abs=0.1)


def test_late_step_is_called_slow_and_the_bar_never_fills_or_goes_back(clock):
    tracked = started(clock)
    clock.now += expected(SEPARATING) * 10
    late = tracked.snapshot()
    assert late["slow"] and late["progress"] < 1.0
    tracked.start(BEAT)
    assert not tracked.snapshot()["slow"]
    assert tracked.snapshot()["progress"] >= late["progress"]


def test_finished_song_corrects_the_pace_for_this_computer(clock):
    tracked = started(clock, paces={BEAT: 0.5})
    clock.now += STEPS[SEPARATING][0] + 20.0  # twenty seconds of work on a hundred seconds of song
    tracked.start(BEAT)
    clock.now += STEPS[BEAT][0] + 10.0
    paces = tracked.finish()
    assert paces[SEPARATING] == pytest.approx(0.2)  # the first time, what it took
    assert paces[BEAT] == pytest.approx(0.3)  # after that, halfway to what it took


def test_very_short_song_teaches_nothing(clock):
    tracked = started(clock, song=5.0, paces={SEPARATING: 0.4})
    clock.now += 60.0
    assert tracked.finish() == {SEPARATING: 0.4}


def test_learned_paces_shorten_or_lengthen_the_guess(clock):
    tracked = started(clock, steps=(SEPARATING,), paces={SEPARATING: 1.0})
    assert tracked.snapshot()["remaining"] == pytest.approx(STEPS[SEPARATING][0] + 100.0, abs=0.1)


def test_paces_are_remembered_between_runs_and_a_bad_file_is_ignored(tmp_path):
    file = tmp_path / "library" / "timings.json"
    assert progress.load_paces(file) == {}
    progress.save_paces(file, {SEPARATING: 0.25})
    assert progress.load_paces(file) == {SEPARATING: 0.25}
    file.write_text('{"Listening to each instrument": "fast", "Some old step": 2, "Finding the beat": 0.1}')
    assert progress.load_paces(file) == {BEAT: 0.1}
    file.write_text("not json")
    assert progress.load_paces(file) == {}


def test_second_round_of_steps_starts_over_on_a_song_that_can_be_played(clock):
    tracked = started(clock)
    clock.now += 50
    tracked.finish()
    tracked.more([FETCHING, ORCHESTRA])
    assert tracked.snapshot()["playable"] and tracked.snapshot()["step"] == 0
    tracked.start(ORCHESTRA)
    shown = tracked.snapshot()
    assert (shown["stage"], shown["step"], shown["steps"], shown["playable"]) == (ORCHESTRA, 2, 2, True)
    assert shown["remaining"] == pytest.approx(expected(ORCHESTRA), abs=0.1) and shown["progress"] < 0.01


def test_second_round_keeps_what_the_first_learned_and_a_download_teaches_nothing(clock):
    tracked = started(clock, steps=(SEPARATING,))
    clock.now += STEPS[SEPARATING][0] + 20  # 0.2 seconds for each second of song
    first = tracked.finish()
    tracked.more([FETCHING, ORCHESTRA])
    tracked.start(FETCHING)
    clock.now += 300
    tracked.start(ORCHESTRA)
    clock.now += STEPS[ORCHESTRA][0] + 100
    learned = tracked.finish()
    assert learned[SEPARATING] == first[SEPARATING] == pytest.approx(0.2)
    assert learned[ORCHESTRA] == pytest.approx(1.0) and FETCHING not in learned
