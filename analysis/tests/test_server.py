import json
import threading

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from ear_coach import library, pipeline, server
from ear_coach.jobs import Analysis

STEPS = ["Separating the instruments", "Finding the beat"]


def write_song(folder, title="My Song", tracks=("vocals", "piano")):
    (folder / "stems").mkdir(parents=True)
    chart = {
        "title": title,
        "duration": 10.0,
        "tempo": 100.0,
        "beats": [0.0, 0.6],
        "level_rate": 4,
        "tracks": [{"id": track, "name": track.title(), "peak": 0.2, "heard": 9.0, "levels": [0, 50, 99]} for track in tracks],
        "sections": [{"start": 0.0, "end": 10.0, "label": "A"}],
    }
    (folder / "song.json").write_text(json.dumps(chart))
    for track in tracks:
        (folder / "stems" / f"{track}.flac").write_bytes(track.encode())


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setattr(pipeline, "LIBRARY", tmp_path / "library")
    monkeypatch.setattr(server, "SONGS", tmp_path / "songs")
    gate, more = threading.Event(), threading.Event()

    def fake_analyze(song, title, progress):
        progress.plan(STEPS)
        progress.song_lasts(100.0)
        progress.start(STEPS[0])
        gate.wait(5)
        if "broken" in song.name:
            raise RuntimeError("could not read it")
        write_song(pipeline.LIBRARY / pipeline.slugify(song.stem), title)
        if "orchestra" in song.name:
            progress.more(STEPS[1:])
            progress.start(STEPS[1])
            more.wait(5)

    analysis = Analysis(fake_analyze)
    client = TestClient(server.create_app(analysis, web=tmp_path / "no-web"))
    client.gate, client.more, client.analysis = gate, more, analysis
    return client


def upload(client, name):
    return client.post("/api/songs", files={"file": (name, b"audio", "audio/mpeg")})


def test_new_song_shows_as_working_then_ready_with_its_instruments(app):
    job = upload(app, "Night Drive.mp3").json()
    assert (job["id"], job["title"]) == ("night-drive", "Night Drive")
    assert job["state"] in ("queued", "working")
    assert app.get("/api/songs").json()["working"][0]["id"] == "night-drive"
    app.gate.set()
    app.analysis.wait()
    songs = app.get("/api/songs").json()
    assert songs["working"] == []
    assert [(song["title"], song["tracks"]) for song in songs["ready"]] == [("Night Drive", ["Vocals", "Piano"])]


def test_failed_song_keeps_its_error(app):
    app.gate.set()
    upload(app, "broken.mp3")
    app.analysis.wait()
    job = app.get("/api/songs").json()["working"][0]
    assert (job["state"], job["error"]) == ("failed", "could not read it")


def test_failed_song_can_be_tried_again_or_removed(app):
    app.gate.set()
    upload(app, "broken.mp3")
    app.analysis.wait()
    assert app.post("/api/songs/broken/analysis").json()["id"] == "broken"
    app.analysis.wait()
    assert app.delete("/api/songs/broken").json() == {"deleted": "broken"}
    assert app.get("/api/songs").json()["working"] == []
    assert app.delete("/api/songs/broken").status_code == 404


def test_analyzing_again_keeps_the_title_and_needs_the_original_file(app, tmp_path):
    app.gate.set()
    write_song(pipeline.LIBRARY / "my-song", title="My Song (live)")
    assert app.post("/api/songs/my-song/analysis").status_code == 404
    (tmp_path / "songs").mkdir()
    (tmp_path / "songs" / "My Song.mp3").write_bytes(b"audio")
    assert app.post("/api/songs/my-song/analysis").json()["title"] == "My Song (live)"
    assert app.post("/api/songs/nope/analysis").status_code == 404
    app.analysis.wait()


def test_file_that_is_not_audio_is_refused(app):
    assert upload(app, "notes.txt").status_code == 415


def test_upload_name_cannot_escape_the_songs_folder(app, tmp_path):
    app.gate.set()
    upload(app, "../../evil.mp3")
    app.analysis.wait()
    assert (tmp_path / "songs" / "evil.mp3").exists()


def test_song_lists_its_tracks_for_the_mixer(app):
    write_song(pipeline.LIBRARY / "my-song")
    chart = app.get("/api/songs/my-song").json()
    assert [track["id"] for track in chart["tracks"]] == ["vocals", "piano"]
    assert chart["sections"][0]["label"] == "A"


def test_unknown_song_or_track_is_not_found(app):
    write_song(pipeline.LIBRARY / "my-song")
    assert app.get("/api/songs/nope").status_code == 404
    assert app.get("/api/songs/..%2Fsongs").status_code == 404
    assert app.get("/api/songs/nope/audio/piano").status_code == 404
    assert app.get("/api/songs/my-song/audio/trumpet").status_code == 404
    assert app.get("/api/songs/my-song/audio/..%2Fsong").status_code == 404


def test_deleting_a_song_removes_it(app):
    write_song(pipeline.LIBRARY / "my-song")
    assert app.delete("/api/songs/my-song").json() == {"deleted": "my-song"}
    assert app.get("/api/songs").json()["ready"] == []


def test_full_speed_audio_is_the_stored_track_and_odd_speeds_are_refused(app):
    write_song(pipeline.LIBRARY / "my-song")
    assert app.get("/api/songs/my-song/audio/piano").content == b"piano"
    assert app.get("/api/songs/my-song/audio/vocals").content == b"vocals"
    assert app.get("/api/songs/my-song/audio/piano?speed=33").status_code == 422


def test_slowing_stretches_every_track_together_in_one_pass():
    command = library.stretch_command(["a.flac", "b.flac"], ["slow/a.flac", "slow/b.flac"], 75)
    steps = command[command.index("-filter_complex") + 1]
    assert steps.startswith("[0:a][1:a]amerge=inputs=2,rubberband=tempo=0.75:channels=together,asplit=2")
    assert "[all1]pan=stereo|c0=c2|c1=c3[out1]" in steps
    assert command[-4:] == ["-map", "[out1]", "-sample_fmt", "s16", "slow/b.flac"][-4:]


def test_slowed_tracks_are_made_once_and_stay_the_same_length_as_each_other(tmp_path, monkeypatch):
    monkeypatch.setattr(pipeline, "LIBRARY", tmp_path)
    write_song(tmp_path / "my-song")
    wave = np.sin(np.arange(44100) / 20).astype("float32")
    for track, level in (("vocals", 0.2), ("piano", 0.4)):
        sf.write(tmp_path / "my-song" / "stems" / f"{track}.flac", np.column_stack([wave, wave]) * level, 44100)
    slowed = [sf.info(library.audio("my-song", track, 50)) for track in ("vocals", "piano")]
    assert [info.frames for info in slowed] == [slowed[0].frames] * 2
    assert slowed[0].duration == pytest.approx(2.0, abs=0.05) and slowed[0].channels == 2
    made = (tmp_path / "my-song" / "stems-50" / "piano.flac").stat().st_mtime_ns
    assert library.audio("my-song", "piano", 50).stat().st_mtime_ns == made


def test_the_page_is_checked_for_a_newer_build_on_every_visit(tmp_path):
    web = tmp_path / "web"
    web.mkdir()
    (web / "index.html").write_text("<html></html>")
    client = TestClient(server.create_app(Analysis(lambda *_, **__: None), web=web))
    assert client.get("/").headers["cache-control"] == "no-cache"


def test_working_song_reports_its_step_and_how_long_is_left(app):
    upload(app, "Night Drive.mp3")
    for _ in range(200):
        job = app.get("/api/songs").json()["working"][0]
        if job["state"] == "working" and job["step"]:
            break
    assert (job["stage"], job["step"], job["steps"]) == (STEPS[0], 1, 2)
    assert job["remaining"] > 0 and 0 <= job["progress"] < 1 and not job["slow"]
    app.gate.set()
    app.analysis.wait()


def test_song_on_its_second_pass_can_be_opened_and_says_what_is_still_going_on(app):
    upload(app, "With orchestra.mp3")
    app.gate.set()
    for _ in range(500):
        songs = app.get("/api/songs").json()
        if songs["ready"] and songs["ready"][0]["more"]:
            break
    assert songs["working"] == []
    song = songs["ready"][0]
    assert (song["title"], song["more"]["stage"], song["more"]["playable"]) == ("With orchestra", STEPS[1], True)
    assert app.get("/api/songs/with-orchestra").json()["title"] == "With orchestra"
    assert app.delete("/api/songs/with-orchestra").status_code == 409
    app.more.set()
    app.analysis.wait()
    assert app.get("/api/songs").json()["ready"][0]["more"] is None


def test_song_lists_what_its_analysis_could_not_do(app, tmp_path):
    write_song(tmp_path / "library" / "my-song")
    assert app.get("/api/songs").json()["ready"][0]["note"] == ""
    chart = json.loads((tmp_path / "library" / "my-song" / "song.json").read_text())
    (tmp_path / "library" / "my-song" / "song.json").write_text(json.dumps({**chart, "note": "The brass could not be told apart"}))
    assert app.get("/api/songs").json()["ready"][0]["note"] == "The brass could not be told apart"
