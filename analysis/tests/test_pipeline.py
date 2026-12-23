import json

import numpy as np
import soundfile as sf

from ear_coach import models, pipeline
from ear_coach.progress import Progress

RATE = 8000


def tone(seconds, level):
    wave = np.sin(2 * np.pi * 220 * np.arange(round(seconds * RATE)) / RATE) * level * np.sqrt(2)
    return np.column_stack([wave, wave]).astype("float32")


def band(**playing):
    """Ten seconds of every instrument: the named ones at their level, the others as a faint leftover."""
    return {name: tone(10.0, playing.get(name, 0.0005)) for name in pipeline.INSTRUMENTS}


def tracked(monkeypatch, found):
    monkeypatch.setattr(pipeline, "track_beats", lambda recording: found[recording])


def test_beats_come_from_the_drums(monkeypatch):
    drums = [0.5 * beat for beat in range(20)]
    tracked(monkeypatch, {"drums": drums, "mix": [9.0]})
    assert pipeline.find_beats("drums", "mix", 10.0) == drums


def test_song_without_drums_is_tracked_whole(monkeypatch):
    whole = [0.6 * beat for beat in range(16)]
    tracked(monkeypatch, {"drums": [1.0, 2.0], "mix": whole})
    assert pipeline.find_beats("drums", "mix", 10.0) == whole


def test_recording_with_no_pulse_gets_an_even_beat(monkeypatch):
    tracked(monkeypatch, {"drums": [], "mix": [3.0]})
    assert pipeline.find_beats("drums", "mix", 2.0) == [0.0, 0.5, 1.0, 1.5]


def test_tempo_is_the_usual_gap_between_beats():
    assert pipeline.tempo_of([0.0, 0.5, 1.0, 1.5, 3.0]) == 120.0
    assert pipeline.tempo_of([1.0]) == 0.0


def test_demucs_progress_bar_is_read_as_a_share_of_the_work():
    assert pipeline.last_share(b"Separating track song.wav\n") is None
    assert pipeline.last_share(b"\r  7%|#  | 5.8/81.9 [00:01<00:14]\r 45%|####  | 36.8/81.9 [00:04<00:05]") == 0.45
    assert pipeline.last_share(b"\r100%|##########| 81.9/81.9 [00:09<00:00]") == 1.0


def test_only_instruments_that_are_in_the_song_get_a_track():
    found = pipeline.in_the_song(band(piano=0.2, vocals=0.1), RATE)
    assert sorted(found) == ["piano", "vocals"]


def test_the_tracks_together_are_still_the_whole_recording():
    sounds = band(piano=0.2, vocals=0.1)
    found = pipeline.in_the_song(sounds, RATE)
    assert np.allclose(sum(found.values()), sum(sounds.values()), atol=1e-6)


def test_pieces_of_a_solo_instrument_filed_elsewhere_go_back_to_it():
    # Forty seconds of piano, with three and a half seconds of its low notes heard as a bass.
    low_notes = np.vstack([tone(3.5, 0.25), tone(36.5, 0.0005)])
    alone = {name: tone(40.0, 0.0005) for name in pipeline.INSTRUMENTS} | {"piano": tone(40.0, 0.3), "bass": low_notes}
    found = pipeline.in_the_song(alone, RATE)
    assert list(found) == ["piano"]
    assert np.allclose(found["piano"], sum(alone.values()), atol=1e-6)
    # The same bass beside a singer and a piano is an instrument in the song.
    assert sorted(pipeline.in_the_song(alone | {"vocals": tone(40.0, 0.3)}, RATE)) == ["bass", "piano", "vocals"]


def test_sound_no_instrument_claims_stays_on_a_track_of_its_own():
    found = pipeline.in_the_song(band(drums=0.2, other=0.1), RATE)
    assert sorted(found) == ["drums", "other"]


def test_tracks_are_stored_in_mixer_order_with_what_the_mixer_shows(tmp_path):
    folder = tmp_path / "my-song"
    (folder / "stems-70").mkdir(parents=True)  # a slowed copy from an earlier analysis
    tracks = pipeline.write_tracks({"piano": tone(10.0, 0.2), "vocals": tone(10.0, 0.1)}, RATE, folder)
    assert [(track["id"], track["name"]) for track in tracks] == [("vocals", "Vocals"), ("piano", "Piano")]
    assert tracks[1]["peak"] > tracks[0]["peak"] > 0
    assert tracks[0]["heard"] == 10.0 and max(tracks[0]["levels"]) == 99
    assert sorted(path.name for path in (folder / "stems").iterdir()) == ["piano.flac", "vocals.flac"]
    assert sf.info(folder / "stems" / "piano.flac").channels == 2
    assert not (folder / "stems-70").exists()


def test_chart_lists_the_tracks_and_only_the_beats_inside_the_song():
    chart = pipeline.build_chart("My Song", 2.0, [0.5, 1.0, 1.5, 2.5], [{"id": "piano"}])
    assert (chart["title"], chart["duration"], chart["tempo"]) == ("My Song", 2.0, 120.0)
    assert chart["beats"] == [0.5, 1.0, 1.5]
    assert chart["tracks"] == [{"id": "piano"}] and chart["level_rate"] == 4
    json.dumps(chart)


def chart_with(tracks, duration=10.0):
    return {"duration": duration, "tracks": [{"id": name, "heard": heard} for name, heard in tracks.items()]}


def test_second_pass_is_for_songs_where_unnamed_instruments_play_a_real_part():
    assert pipeline.worth_a_closer_look(chart_with({"piano": 9.0, "other": 2.0}))
    assert not pipeline.worth_a_closer_look(chart_with({"vocals": 9.0, "other": 1.5}))
    assert not pipeline.worth_a_closer_look(chart_with({"piano": 9.0}))


def here(tmp_path, monkeypatch, *downloaded):
    """A models folder that holds only these models."""
    monkeypatch.setattr(models, "FOLDER", tmp_path / "models")
    (tmp_path / "models").mkdir(exist_ok=True)
    for model in downloaded:
        model.weights.write_bytes(b"weights")


def stored(tmp_path, monkeypatch, **playing):
    """A song after its first pass, and a model that is already on this computer."""
    here(tmp_path, monkeypatch, models.ORCHESTRA)
    folder = tmp_path / "my-song"
    sounds = {name: tone(10.0, level) for name, level in playing.items()}
    chart = pipeline.build_chart("My Song", 10.0, [0.5, 1.0], pipeline.write_tracks(sounds, RATE, folder))
    (folder / "stems-70").mkdir()  # a slowed copy made since
    return folder, chart


def test_second_pass_splits_the_rest_into_families_and_keeps_the_whole(tmp_path, monkeypatch):
    folder, chart = stored(tmp_path, monkeypatch, piano=0.2, other=0.3)

    def fake_orchestra(track, out, heard):
        out.mkdir()
        for name, level in {"strings": 0.2, "winds": 0.15, "brass": 0.0005, "other": 0.0005}.items():
            sf.write(out / f"{name}.wav", tone(10.0, level), RATE, subtype="FLOAT")

    monkeypatch.setattr(pipeline, "run_orchestra", fake_orchestra)
    monkeypatch.setattr(pipeline, "LIBRARY", tmp_path)
    (tmp_path / "work").mkdir()
    pipeline.look_closer(folder, chart, tmp_path / "work", Progress())
    saved = json.loads((folder / "song.json").read_text())
    assert [track["name"] for track in saved["tracks"]] == ["Piano", "Strings", "Woodwinds"]
    assert "note" not in saved and saved["beats"] == [0.5, 1.0]
    assert sorted(path.name for path in folder.iterdir()) == ["song.json", "stems"]
    together = sum(sf.read(file, dtype="float32")[0] for file in (folder / "stems").iterdir())
    assert np.abs(together - tone(10.0, 0.2 + 0.2 + 0.15 + 0.0005 + 0.0005)).max() < 0.001


def test_song_stays_as_it_was_when_the_second_pass_fails(tmp_path, monkeypatch):
    folder, chart = stored(tmp_path, monkeypatch, piano=0.2, other=0.3)

    def broken(track, out, heard):
        raise RuntimeError("the orchestra model did not finish")

    monkeypatch.setattr(pipeline, "run_orchestra", broken)
    monkeypatch.setattr(pipeline, "LIBRARY", tmp_path)
    pipeline.look_closer(folder, chart, tmp_path, Progress())
    saved = json.loads((folder / "song.json").read_text())
    assert [track["name"] for track in saved["tracks"]] == ["Piano", "Other"]
    assert saved["note"].endswith("the orchestra model did not finish")
    assert (folder / "stems" / "other.flac").exists() and (folder / "stems-70").exists()


def test_main_model_separates_the_song_when_it_is_on_this_computer(tmp_path, monkeypatch):
    here(tmp_path, monkeypatch, models.BAND)
    ran = []
    monkeypatch.setattr(pipeline, "follow", lambda command, heard, settings=None: ran.append((command[2], settings)) or 0)
    assert pipeline.separate(tmp_path / "source.wav", tmp_path) == (tmp_path / "band", "")
    assert ran == [("ear_coach.band", pipeline.GPU_MEMORY)]


def test_older_model_steps_in_when_the_main_one_is_missing_or_fails(tmp_path, monkeypatch):
    here(tmp_path, monkeypatch)
    ran = []
    monkeypatch.setattr(pipeline, "follow", lambda command, heard, settings=None: ran.append(command[2]) or int(command[2] != "demucs"))
    demucs = (tmp_path / pipeline.DEMUCS / "source", pipeline.FALLBACK_NOTE)
    assert pipeline.separate(tmp_path / "source.wav", tmp_path) == demucs and ran == ["demucs"]
    models.BAND.weights.write_bytes(b"weights")
    assert pipeline.separate(tmp_path / "source.wav", tmp_path) == demucs and ran == ["demucs", "ear_coach.band", "demucs"]


def test_song_is_still_analyzed_when_the_main_model_cannot_be_downloaded(monkeypatch):
    def offline(model, heard):
        raise OSError("no network")

    monkeypatch.setattr(models, "fetch", offline)
    pipeline.get_model()
