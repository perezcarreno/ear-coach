from ear_coach.structure import find_sections, letters


def test_sections_are_lettered_in_the_order_their_kind_is_first_heard():
    assert letters([2, 0, 2, 1, 0]) == ["A", "B", "A", "C", "B"]


def test_song_with_too_few_beats_is_one_section(tmp_path):
    assert find_sections(tmp_path / "unused.flac", [0.5, 1.0], 12.0) == [
        {"start": 0.0, "end": 12.0, "label": "A"}
    ]
