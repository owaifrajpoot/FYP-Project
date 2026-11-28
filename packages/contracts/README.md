# API contract between the Node API and the AI service

The AI service publishes its exact contract as OpenAPI at `http://localhost:8000/openapi.json`
(interactive docs at `/docs`). Its source of truth is the Pydantic models in `services/ai/app`.

| Endpoint | Request model | Response model | TypeScript mirror |
| --- | --- | --- | --- |
| `POST /v1/rubric/draft` | `DraftRequest` (`app/rubric/schemas.py`) | `DraftResponse` | `DraftRubricResult` in `apps/api/src/services/aiClient.ts` |
| `POST /v1/rubric/validate` | `Rubric` | `ValidateResponse` | `ValidateRubricResult` |
| `POST /v1/grade` | `GradeRequest` (`app/grader/schemas.py`) | `GradeResult` | `AiGradeResult` in `apps/api/src/services/aiTypes.ts` |

Field names are snake_case on both sides. When a Pydantic model changes, update the TypeScript
mirror in the same commit.

Planned (Iteration 3): generate the TypeScript types from `openapi.json` automatically so the two
sides cannot drift apart.
