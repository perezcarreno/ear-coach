"""Keeps track of how far a song's analysis is and guesses how long the rest will take.

The guess comes from the song's length and from how long each step took on this computer before.
"""

import json
import threading
import time
from collections.abc import Callable, Sequence
from pathlib import Path

GETTING = "Downloading the separation model"
READING = "Reading the audio"
SEPARATING = "Separating the instruments"
LISTENING = "Listening to each instrument"
BEAT = "Finding the beat"
SECTIONS = "Mapping the sections"
FETCHING = "Downloading the orchestra model"
ORCHESTRA = "Finding the strings, woodwinds and brass"

# For each step: seconds before it gets to the song, such as loading a model, then seconds of work for
# each second of song. Measured on an Apple M-series laptop. The second number is the step's pace, and
# every finished song corrects it for this computer.
STEPS: dict[str, tuple[float, float]] = {
    GETTING: (60.0, 0.0),  # once, and it depends on the connection, not on the song
    READING: (0.1, 0.001),
    SEPARATING: (9.0, 0.45),
    LISTENING: (0.3, 0.018),
    BEAT: (1.5, 0.0015),
    SECTIONS: (0.2, 0.0047),
    FETCHING: (120.0, 0.0),
    ORCHESTRA: (12.0, 0.56),
}
ONCE = {GETTING, FETCHING}  # steps whose time says nothing about how fast this computer gets through a song
SHORTEST_SONG = 60.0  # seconds. A shorter song is mostly start-up time and teaches little about pace
TRUST = 0.3  # once a step has reported this much of its work, its own pace replaces the guess
LATE = 1.5  # a step running this many times over its guess, plus a few seconds, is called slow
LATE_SECONDS = 5.0
NEARLY = 0.99  # the bar never fills before the work is done


class Progress:
    """One song's way through its steps. The worker reports into it, and the library screen reads it."""

    def __init__(self, announce: Callable[[str], None] | None = None, clock: Callable[[], float] = time.monotonic):
        self._announce = announce
        self._clock = clock
        self._lock = threading.Lock()
        self._steps: list[str] = []
        self._paces: dict[str, float] = {}
        self._song: float | None = None
        self._at = -1  # the step being worked on
        self._planned = 0.0
        self._began = 0.0
        self._share: float | None = None  # how much of the step is done, when the step can tell
        self._mark: tuple[float, float] | None = None  # when the step first got somewhere, and how far it was
        self._took: dict[str, float] = {}
        self._best = 0.0
        self._playable = False

    def plan(self, steps: Sequence[str], paces: dict[str, float] | None = None) -> None:
        """Sets the steps this song will go through. `paces` are the ones learned on this computer."""
        with self._lock:
            self._steps, self._paces = list(steps), dict(paces or {})
            self._planned = self._clock()

    def more(self, steps: Sequence[str]) -> None:
        """Starts a second round of steps for a song that can already be played while they run."""
        with self._lock:
            self._steps, self._at, self._took, self._best = list(steps), -1, {}, 0.0
            self._planned, self._playable = self._clock(), True

    def song_lasts(self, seconds: float) -> None:
        with self._lock:
            self._song = seconds

    def start(self, step: str) -> None:
        with self._lock:
            now = self._clock()
            self._close(now)
            self._at, self._began, self._share, self._mark = self._steps.index(step), now, None, None
        if self._announce:
            self._announce(step)

    def part(self, share: float) -> None:
        """How much of the current step is done, from 0 to 1, for a step that can tell."""
        with self._lock:
            self._share = min(max(share, 0.0), 1.0)
            if self._share > 0 and (self._mark is None or self._share < self._mark[1]):  # the first report, or a fresh start
                self._mark = (self._clock(), self._share)

    def finish(self) -> dict[str, float]:
        """Ends the last step. Returns the paces to remember, corrected by how long this song took."""
        with self._lock:
            self._close(self._clock())
            paces = dict(self._paces)
            if self._song is None or self._song < SHORTEST_SONG:
                return paces
            for step, took in self._took.items():
                if step in ONCE:
                    continue
                pace = max(took - STEPS[step][0], 0.0) / self._song
                paces[step] = (paces[step] + pace) / 2 if step in paces else pace
            self._paces = paces  # a second round of steps starts from what this one learned
            return paces

    def snapshot(self) -> dict:
        """What the library screen shows: the step, how far along the whole song is and how long is left."""
        with self._lock:
            if self._at < 0:
                idle = {"stage": "", "step": 0, "steps": len(self._steps), "progress": 0.0, "remaining": None}
                return {**idle, "slow": False, "playable": self._playable}
            now = self._clock()
            step = self._steps[self._at]
            shown = {"stage": step, "step": self._at + 1, "steps": len(self._steps), "playable": self._playable}
            if self._song is None:
                return {**shown, "progress": 0.0, "remaining": None, "slow": False}
            left, slow = self._left(step, now)
            remaining = left + sum(self._expected(later) for later in self._steps[self._at + 1 :])
            spent = now - self._planned
            self._best = max(self._best, min(spent / (spent + remaining), NEARLY))
            return {**shown, "progress": round(self._best, 4), "remaining": round(remaining, 1), "slow": slow}

    def _left(self, step: str, now: float) -> tuple[float, bool]:
        """Seconds the current step still needs, and whether it is running well past its guess."""
        expected = self._expected(step)
        spent = now - self._began
        least = max(0.05 * expected, 0.5)
        if self._share is None:
            return max(expected - spent, least), spent > expected * LATE + LATE_SECONDS
        # A step that reports its work starts on the guess and moves to its own pace as that becomes clear.
        left = max(expected - spent, (expected - STEPS[step][0]) * (1 - self._share))
        if self._mark and self._share > self._mark[1]:
            since, done = now - self._mark[0], self._share - self._mark[1]
            trust = min(done / TRUST, 1.0)
            left = (1 - trust) * left + trust * (since / done) * (1 - self._share)
        return max(left, least), False

    def _expected(self, step: str) -> float:
        start, pace = STEPS[step]
        return start + self._paces.get(step, pace) * (self._song or 0.0)

    def _close(self, now: float) -> None:
        if self._at >= 0:
            self._took[self._steps[self._at]] = now - self._began


def load_paces(file: Path) -> dict[str, float]:
    """The paces learned on this computer. Empty before the first song, or when the file cannot be read."""
    try:
        saved = json.loads(file.read_text())
    except (OSError, ValueError):
        return {}
    if not isinstance(saved, dict):
        return {}
    return {step: float(pace) for step, pace in saved.items() if step in STEPS and isinstance(pace, int | float) and pace >= 0}


def save_paces(file: Path, paces: dict[str, float]) -> None:
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps({step: round(pace, 5) for step, pace in paces.items()}, indent=1))
