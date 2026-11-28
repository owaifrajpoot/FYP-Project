"""Text similarity for the meaning check (5) and the class consistency check (7).

With an embedding provider configured, similarity is semantic (cosine of embeddings). Without
one, a TF-IDF cosine over words and word pairs is used. Word similarity cannot see paraphrases,
so it is only used to find near-identical answers, never to judge meaning.
"""

from __future__ import annotations

import math
import re
from collections import Counter

from ..providers import EmbeddingProvider

_WORD = re.compile(r"[a-z0-9]+")


def _terms(text: str) -> list[str]:
    words = _WORD.findall(text.lower())
    return words + [f"{a}_{b}" for a, b in zip(words, words[1:], strict=False)]


def tfidf_cosine_matrix(texts: list[str]) -> list[list[float]]:
    docs = [Counter(_terms(t)) for t in texts]
    df = Counter(term for doc in docs for term in doc)
    n = len(docs)
    vectors = []
    for doc in docs:
        vec = {t: (1 + math.log(c)) * math.log((1 + n) / (1 + df[t]) + 1) for t, c in doc.items()}
        norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
        vectors.append({t: v / norm for t, v in vec.items()})
    return [[sum(v * b.get(t, 0.0) for t, v in a.items()) for b in vectors] for a in vectors]


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na, nb = math.sqrt(sum(x * x for x in a)), math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


async def similarity_matrix(
    texts: list[str], embedder: EmbeddingProvider | None
) -> tuple[list[list[float]], str]:
    if embedder is None:
        return tfidf_cosine_matrix(texts), "word-tfidf"
    vectors = await embedder.embed(texts)
    return [[cosine(a, b) for b in vectors] for a in vectors], f"embedding:{embedder.model}"
