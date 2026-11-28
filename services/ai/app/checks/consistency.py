"""Check 7: class consistency.

The core promise of the project is that paper 1 and paper 60 are judged by the same standard.
This check looks across a whole class: two answers to the same question that say nearly the same
thing but received clearly different marks are shown to the teacher side by side.
"""

from __future__ import annotations

from pydantic import BaseModel, Field

from ..providers import EmbeddingProvider
from .similarity import similarity_matrix

WORD_THRESHOLD = 0.75
EMBEDDING_THRESHOLD = 0.92


class ConsistencyItem(BaseModel):
    id: str
    text: str
    marks: float = Field(ge=0)


class ConsistencyRequest(BaseModel):
    max_marks: float = Field(gt=0)
    items: list[ConsistencyItem] = Field(max_length=500)
    threshold: float | None = Field(default=None, ge=0, le=1)


class ConsistencyFinding(BaseModel):
    a: str
    b: str
    similarity: float
    marks_a: float
    marks_b: float


class ConsistencyResponse(BaseModel):
    method: str
    threshold: float
    findings: list[ConsistencyFinding]


async def check_consistency(
    req: ConsistencyRequest, embedder: EmbeddingProvider | None
) -> ConsistencyResponse:
    items = [i for i in req.items if i.text.strip()]
    if len(items) < 2:
        return ConsistencyResponse(method="none", threshold=0, findings=[])
    matrix, method = await similarity_matrix([i.text for i in items], embedder)
    threshold = req.threshold or (EMBEDDING_THRESHOLD if embedder else WORD_THRESHOLD)
    min_gap = max(1.0, 0.25 * req.max_marks)
    findings = []
    for x in range(len(items)):
        for y in range(x + 1, len(items)):
            sim = matrix[x][y]
            gap = abs(items[x].marks - items[y].marks)
            if sim >= threshold and gap >= min_gap:
                findings.append(
                    ConsistencyFinding(
                        a=items[x].id,
                        b=items[y].id,
                        similarity=round(sim, 3),
                        marks_a=items[x].marks,
                        marks_b=items[y].marks,
                    )
                )
    findings.sort(key=lambda f: (-abs(f.marks_a - f.marks_b), -f.similarity))
    return ConsistencyResponse(method=method, threshold=threshold, findings=findings)
