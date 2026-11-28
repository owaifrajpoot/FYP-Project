from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app

from .conftest import PHOTOSYNTHESIS_ANSWER

RUBRIC = {
    "question_id": "Q1",
    "max_marks": 6,
    "points": [
        {"id": "Q1-P1", "description": "Light energy is converted into chemical energy", "marks": 4},
        {"id": "Q1-P2", "description": "Chlorophyll is the pigment that absorbs light", "marks": 2},
    ],
}


def client(token: str = "") -> TestClient:
    app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None, ai_provider="fake", ai_service_token=token
    )
    return TestClient(app)


def test_health():
    body = client().get("/health").json()
    assert body["status"] == "ok"
    assert body["prompts"]["grade_points"] == "grade_points.v1"


def test_token_is_enforced_when_configured():
    c = client(token="secret")
    assert c.post("/v1/rubric/validate", json=RUBRIC).status_code == 401
    ok = c.post("/v1/rubric/validate", json=RUBRIC, headers={"X-Service-Token": "secret"})
    assert ok.status_code == 200


def test_validate_returns_hash_and_issues():
    body = client().post("/v1/rubric/validate", json={**RUBRIC, "max_marks": 10}).json()
    assert body["valid"] is False
    assert body["issues"][0]["code"] == "MARKS_SUM_MISMATCH"
    assert len(body["hash"]) == 64


def test_draft_with_fake_provider():
    res = client().post(
        "/v1/rubric/draft",
        json={
            "question_id": "Q1",
            "question": "Explain photosynthesis.",
            "model_answer": PHOTOSYNTHESIS_ANSWER,
            "max_marks": 6,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["provider"] == "fake"
    assert body["rubric"]["points"][0]["id"] == "Q1-P1"


def test_grade_with_fake_provider():
    res = client().post(
        "/v1/grade",
        json={
            "answer_id": "a1",
            "question": "Explain photosynthesis.",
            "rubric": RUBRIC,
            "transcript": PHOTOSYNTHESIS_ANSWER,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["answer_id"] == "a1"
    assert len(body["passes"]) == 3


def test_grade_refuses_invalid_rubric():
    res = client().post(
        "/v1/grade",
        json={
            "answer_id": "a1",
            "question": "Q",
            "rubric": {**RUBRIC, "max_marks": 10},
            "transcript": "x",
        },
    )
    assert res.status_code == 422
