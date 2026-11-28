"""Handwriting reader (Module 3): vision-model transcription read twice, with doubtful words flagged."""

from .merge import clean_text, compare_reads, merge_answer
from .reader import HandwritingReader
from .schemas import PageAnswer, ReadPageRequest, ReadPageResponse, UncertainSpan

__all__ = [
    "HandwritingReader",
    "PageAnswer",
    "ReadPageRequest",
    "ReadPageResponse",
    "UncertainSpan",
    "clean_text",
    "compare_reads",
    "merge_answer",
]
