from dataclasses import replace

import pytest

from ear_coach import models
from ear_coach.models import BAND, ORCHESTRA


@pytest.mark.parametrize("model", [BAND, ORCHESTRA])
def test_model_listens_in_windows_that_overlap_by_half(model):
    assert models.windows(model.window * 2, model.step) == [0, model.step, 2 * model.step, 3 * model.step]
    assert models.windows(100, model.step) == [0]


@pytest.mark.parametrize("model", [BAND, ORCHESTRA])
def test_windows_fade_into_each_other_but_not_at_the_ends_of_the_song(model):
    length = model.window * 2
    first, middle, last = (models.weight(start, length, model) for start in (0, model.step, 3 * model.step))
    assert first[0] == 1.0 and first[-1] == 0.0
    assert middle[0] == 0.0 and middle[-1] == 0.0 and middle[model.window // 2] == 1.0
    assert last[0] == 0.0 and last[-1] == 1.0


def test_first_model_returns_the_six_tracks_a_song_starts_with():
    assert sorted(BAND.hears) == ["bass", "drums", "guitar", "other", "piano", "vocals"]
    assert len(ORCHESTRA.hears) == 53 and len(set(ORCHESTRA.hears)) == 53


def test_model_is_downloaded_once_and_only_appears_when_it_is_whole(tmp_path, monkeypatch):
    monkeypatch.setattr(models, "FOLDER", tmp_path / "models")
    source = tmp_path / "source.ckpt"
    source.write_bytes(b"w" * 3_000_000)
    model = replace(BAND, file="model.ckpt", url=source.as_uri())
    heard = []
    assert models.fetch(model, heard.append) == tmp_path / "models" / "model.ckpt"
    assert model.weights.read_bytes() == source.read_bytes() and heard[-1] == 1.0 and heard == sorted(heard)
    assert [path.name for path in model.weights.parent.iterdir()] == ["model.ckpt"]
    source.unlink()
    assert models.fetch(model, heard.append) == model.weights


def test_download_that_fails_leaves_no_model_behind(tmp_path, monkeypatch):
    monkeypatch.setattr(models, "FOLDER", tmp_path / "models")
    model = replace(BAND, file="model.ckpt", url=(tmp_path / "missing.ckpt").as_uri())
    with pytest.raises(OSError):
        models.fetch(model)
    assert not model.weights.exists()
