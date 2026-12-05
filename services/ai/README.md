# AI service (Python, FastAPI)

The stateless service that does all AI work for the exam checking system. The Node API sends it
work and stores the results; this service never touches the database.

| Module | Folder | Status |
| --- | --- | --- |
| Rubric engine (Module 4): draft, validate, hash | `app/rubric/` | Iteration 1 |
| Grading engine (Module 5): per-point verdicts, 3 passes, evidence, confidence | `app/grader/` | Iteration 1 |
| Cross-checks (Module 6): evidence, numeric, injection; judge inside the grader | `app/checks/` | Iteration 1 (rest in Iteration 4) |
| AI providers: fake, Gemini, OpenRouter, OpenAI, Anthropic, Ollama | `app/providers/` | Iteration 1 (local models in Iteration 4) |
| Versioned prompts | `app/prompts/` | Iteration 1 |
| Image pipeline (Module 2) | `app/image/` | Iteration 2 |
| Handwriting reader (Module 3) | `app/reader/` | Iteration 2 |

## Run it

You need Python 3.12+ and [uv](https://docs.astral.sh/uv/).

```bash
cd services/ai
uv sync --extra providers      # install dependencies (drop --extra providers for fake-only)
uv run pytest                  # run the tests (no API key needed)
uv run uvicorn app.main:app --reload --port 8000
```

Open http://localhost:8000/docs for the interactive API documentation.

By default `AI_PROVIDER=fake`: a word-overlap stand-in that needs no API key. It exists only so
the app can be developed and demoed offline; it is **not** the real grader. Set `AI_PROVIDER`
to `gemini`, `openrouter`, `openai`, `anthropic` or `ollama` and the matching API key in `.env` to
use a real model. Check the provider's current model names and set `GEMINI_MODEL` /
`OPENROUTER_MODEL` / `OPENAI_MODEL` / `ANTHROPIC_MODEL` accordingly, then test with
`uv run python -m app.devtools.check_model --image`.

Every cloud provider is wrapped in `MeteredProvider`: calls are paced (`AI_REQUESTS_PER_MINUTE`),
short rate limits are retried, and a daily limit raises `QuotaExceeded`, which the API returns as
HTTP 429 `{"code": "AI_QUOTA", "retry_after", "daily"}`. Node then postpones the job; a limit is
never turned into an empty reading or a mark. Each response carries an `X-AI-Calls` header with
the number of model calls it used.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Status, active provider and prompt versions |
| POST | `/v1/rubric/draft` | Draft a rubric from a question and model answer |
| POST | `/v1/rubric/validate` | Check a rubric before locking; returns issues and its hash |
| POST | `/v1/grade` | Grade one typed/transcribed answer against a locked rubric |

All `/v1` endpoints require the `X-Service-Token` header when `AI_SERVICE_TOKEN` is set.

## Changing a prompt

Never edit an existing prompt file. Copy it to the next version (`grade_points.v2.md`), change
it, bump `ACTIVE_VERSIONS` in `app/prompts/__init__.py`, and run the tests. Every result records
the prompt version that produced it.
