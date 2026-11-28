# AI-Based Subjective Exam Checking System

Final Year Project, Department of Computer Science, Air University Multan (Session 2023–2027).
Owaif Amir (233586) and Abdullah Altaf (233558).

Teachers mark subjective answers inconsistently over a long marking session, and naive AI marking
matches keywords instead of meaning. This system marks every script against the same **locked
rubric**, judges **meaning**, shows the **student's own words as evidence** for every mark,
cross-checks itself, and leaves the **final decision with the teacher**.

## How it is built

| Part | Folder | Technology |
| --- | --- | --- |
| Web app (teacher screens) | `apps/web` | React 19, Vite, TypeScript, Tailwind CSS, TanStack Query |
| Web API (logic, database, jobs) | `apps/api` | Node.js 22, Express 5, TypeScript, Mongoose, Zod |
| AI service (rubric, grading, cross-checks; images and OCR next) | `services/ai` | Python 3.12, FastAPI, Pydantic |
| Evaluation (results chapter) | `evaluation` | Python |
| Shared API contract | `packages/contracts` | Documentation of the JSON shapes |
| Report and literature review | `docs` | |

Node owns the business logic and the database. The Python AI service is **stateless**: it receives
work, returns results, and never touches the database.

## Status

- **Iteration 0 (setup)**: monorepo, Docker Compose, CI. Done.
- **Iteration 1 (grading engine on typed answers)**: in progress. Rubric drafting, locking and versioning;
  3-pass per-point grading with evidence; evidence verification, numeric checks, injection detection,
  optional second-model judge; teacher review with overrides, approval and an audit log.
- Iteration 2: scanned scripts (image pipeline, handwriting reading). Iterations 3–6: see the plan.

## Run it on your laptop

### Option A: everything in Docker (simplest)

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/).
2. Copy `.env.example` to `.env` (works as-is with the fake AI provider).
3. `docker compose up --build`
4. Open http://localhost:5173 and create a teacher account.

### Option B: run the apps directly (best for development)

Needs Node.js 22+, Python 3.12+, [uv](https://docs.astral.sh/uv/) and Docker (for MongoDB).

```bash
cp .env.example .env                   # then set JWT_SECRET to a long random string
docker compose up -d mongo redis minio # databases only
npm install                            # Node dependencies for api and web

# three terminals:
cd services/ai && uv sync --extra providers && uv run uvicorn app.main:app --reload --port 8000
npm run dev:api                        # http://localhost:4000
npm run dev:web                        # http://localhost:5173
```

### Using a real AI model

The default `AI_PROVIDER=fake` is a word-overlap stand-in for offline development. It is **not**
the real grader. For real marking, set in `.env`:

```bash
AI_PROVIDER=gemini
GEMINI_API_KEY=your-key
```

`openai` and `anthropic` work the same way. Use only anonymised or test answers with free API
tiers: some free tiers may use submitted data to improve their products.

## Tests

```bash
cd services/ai && uv run pytest     # AI service
npm run test -w apps/api            # API (downloads an in-memory MongoDB on first run)
npm run test -w apps/web            # web app
```

GitHub Actions runs all of them on every push.

## Rules that keep the project sound

- **Never commit real student data or API keys.** `.env` and `evaluation/data/` are git-ignored.
- **A locked rubric never changes.** Edits after locking create a new version.
- **Nothing the AI produces is overwritten.** Every grading result is stored whole; teacher
  overrides are stored next to it and logged.
- **Prompts are versioned.** Never edit a prompt file; add a new version (see `services/ai/README.md`).
