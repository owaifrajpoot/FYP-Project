"""Cross-checking and safety layer (Module 6).

Implemented here: evidence verification (check 4), numeric checking, prompt-injection detection
(check 8). Multi-pass self-consistency (check 2), rule checks (check 6) and the second-model judge
(check 3) live in the grading engine. Double reading (check 1), the meaning sanity check (check 5)
and class consistency (check 7) arrive in later iterations.
"""

from .evidence import EvidenceCheck, verify_evidence
from .injection import detect_injection, fence_student_text
from .numeric import NumericCheck, check_numeric

__all__ = [
    "EvidenceCheck",
    "NumericCheck",
    "check_numeric",
    "detect_injection",
    "fence_student_text",
    "verify_evidence",
]
