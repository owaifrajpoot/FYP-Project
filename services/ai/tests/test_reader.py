from __future__ import annotations

import base64

import pytest

from app.devtools.synth import SAMPLE_STUDENTS, draw_answer_page, to_jpeg_bytes
from app.providers import FakeProvider, ProviderError, ScriptedProvider
from app.reader import HandwritingReader, ReadPageRequest, compare_reads, merge_answer


@pytest.fixture(scope="module")
def page_b64() -> str:
    page = draw_answer_page(SAMPLE_STUDENTS[0], [1, 2], exam_id="e", cover=False, page_no=1, seed=1)
    return base64.b64encode(to_jpeg_bytes(page.image)).decode()


def request(page_b64: str) -> ReadPageRequest:
    return ReadPageRequest(page_id="p1", image_b64=page_b64, question_numbers=[1, 2])


Q1 = "Plants use sunlight to make food. Light energy becomes chemical energy."
Q2 = "Mitosis makes 2 identical cells."


class TestMerge:
    def test_identical_reads_need_no_check(self):
        answer = merge_answer(1, Q1, Q1, False)
        assert answer.agreement == 1 and not answer.needs_check and answer.uncertain == []

    def test_model_unsure_words_are_flagged_and_unwrapped(self):
        answer = merge_answer(
            1, "Light is [?converted?] into energy", "Light is converted into energy", False
        )
        assert answer.text == "Light is converted into energy"
        assert [(u.text, u.reason) for u in answer.uncertain] == [("converted", "model_unsure")]
        assert answer.needs_check

    def test_differing_numbers_are_called_out(self):
        _, spans = compare_reads("g = 9.8 m/s2", "g = 9.3 m/s2")
        assert spans and spans[0].reason == "number_differs" and spans[0].text == "9.8"

    def test_disagreeing_words(self):
        agreement, spans = compare_reads("the cell wall is rigid", "the cell wall is rapid")
        assert agreement < 1 and spans[0].reason == "readers_disagree"

    def test_punctuation_and_case_do_not_count(self):
        agreement, spans = compare_reads("Mitosis, makes cells.", "mitosis makes cells")
        assert agreement == 1 and spans == []

    def test_illegible_and_diagram_need_check(self):
        assert merge_answer(1, "The [illegible] absorbs light", None, False).illegible
        diagram = merge_answer(2, "See [diagram] above", None, False)
        assert diagram.has_diagram and diagram.needs_check


async def test_two_agreeing_reads(page_b64):
    reading = {
        "roll_number": "233101",
        "answers": [{"question_number": 1, "text": Q1}, {"question_number": 2, "text": Q2}],
    }
    provider = ScriptedProvider({"read_page": [reading, reading]})
    result = await HandwritingReader(provider, None, same_model_second=True).read_page(request(page_b64))
    assert result.roll_number == "233101"
    assert [a.question_number for a in result.answers] == [1, 2]
    assert not result.needs_check
    assert len(result.reads) == 2
    first, second = provider.requests
    assert first.images and first.images[0][1] == "image/jpeg"
    assert "second reading" in second.user and "second reading" not in first.user


async def test_disagreement_on_a_number_needs_check(page_b64):
    one = {"roll_number": "233101", "answers": [{"question_number": 2, "text": Q2}]}
    two = {"roll_number": "233101", "answers": [{"question_number": 2, "text": Q2.replace("2", "4")}]}
    reader = HandwritingReader(ScriptedProvider({"read_page": [one, two]}), None, same_model_second=True)
    result = await reader.read_page(request(page_b64))
    assert result.needs_check
    assert result.answers[0].uncertain[0].reason == "number_differs"


async def test_continuation_and_unknown_questions(page_b64):
    reading = {
        "roll_number": None,
        "answers": [{"question_number": None, "text": "continued text"}, {"question_number": 7, "text": ""}],
    }
    reader = HandwritingReader(ScriptedProvider({"read_page": [reading]}), None, same_model_second=False)
    result = await reader.read_page(request(page_b64))
    assert [a.question_number for a in result.answers] == [None]
    assert result.needs_check  # single read is never trusted blindly


async def test_roll_number_disagreement_is_dropped(page_b64):
    a = {"roll_number": "233101", "answers": [{"question_number": 1, "text": Q1}]}
    b = {"roll_number": "233107", "answers": [{"question_number": 1, "text": Q1}]}
    reader = HandwritingReader(ScriptedProvider({"read_page": [a, b]}), None, same_model_second=True)
    assert (await reader.read_page(request(page_b64))).roll_number is None


async def test_failed_reading_asks_teacher(page_b64):
    provider = ScriptedProvider({"read_page": [ProviderError("down")] * 4})
    result = await HandwritingReader(provider, None, same_model_second=True).read_page(request(page_b64))
    assert result.answers == [] and result.needs_check and "could not be read" in result.message


async def test_fake_provider_explains_it_cannot_read(page_b64):
    result = await HandwritingReader(FakeProvider(), None, same_model_second=True).read_page(
        request(page_b64)
    )
    assert result.needs_check and "No AI model is configured" in result.message


class TestPageIdentity:
    async def test_cover_page_details_are_read(self, page_b64):
        cover = {
            "page_kind": "cover",
            "roll_number": "233101",
            "student_name": "Ali Raza",
            "extra_sheets": "2",
            "answers": [{"question_number": 1, "text": Q1}],
        }
        reader = HandwritingReader(
            ScriptedProvider({"read_page": [cover, cover]}), None, same_model_second=True
        )
        identity = (await reader.read_page(request(page_b64))).identity
        assert identity.page_kind == "cover" and identity.roll_candidates == ["233101"]
        assert identity.student_name == "Ali Raza" and identity.extra_sheets == 2 and not identity.uncertain

    async def test_disagreeing_roll_numbers_are_kept_as_candidates(self, page_b64):
        a = {"page_kind": "cover", "roll_number": "233105", "answers": []}
        b = {"page_kind": "cover", "roll_number": "233106", "answers": []}
        reader = HandwritingReader(ScriptedProvider({"read_page": [a, b]}), None, same_model_second=True)
        result = await reader.read_page(request(page_b64))
        assert result.roll_number is None
        assert result.identity.roll_candidates == ["233105", "233106"] and result.identity.uncertain

    async def test_null_like_values_are_ignored(self, page_b64):
        page = {"page_kind": "continuation", "roll_number": "null", "student_name": "N/A", "answers": []}
        reader = HandwritingReader(
            ScriptedProvider({"read_page": [page, page]}), None, same_model_second=True
        )
        identity = (await reader.read_page(request(page_b64))).identity
        assert identity.page_kind == "continuation" and identity.roll_candidates == []
        assert identity.student_name is None and identity.extra_sheets is None

    async def test_readers_disagree_on_whether_it_is_a_cover(self, page_b64):
        a = {"page_kind": "cover", "roll_number": "233101", "answers": []}
        b = {"page_kind": "continuation", "roll_number": None, "answers": []}
        reader = HandwritingReader(ScriptedProvider({"read_page": [a, b]}), None, same_model_second=True)
        identity = (await reader.read_page(request(page_b64))).identity
        assert identity.page_kind == "cover" and identity.uncertain
