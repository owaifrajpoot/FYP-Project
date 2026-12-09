# Instructions for AI coding assistants working in this repository

This is a Final Year Project: an AI-based subjective exam checking system. Read `README.md` first.

## Architecture rules (do not break these)

- `apps/web` (React) talks only to `apps/api` (Node). Node owns business logic, auth and MongoDB.
- `services/ai` (Python FastAPI) is **stateless**: no database access, no file storage. It receives
  work from Node and returns results.
- Rubric points use the AI service's snake_case field names everywhere (Mongo, API, web) so they
  pass between Node and Python unchanged. Keep `apps/api/src/services/aiTypes.ts`,
  `apps/web/src/lib/types.ts` and the Pydantic models in `services/ai/app` in step.

## Grading rules (the core idea of the project)

- Grading only ever uses a **locked** rubric. A locked rubric is immutable; edits create a new version.
- Each rubric point is judged separately with a quote from the student's answer as evidence.
- Multiple passes (default 3) with the rubric order shuffled by a fixed seed; median marks.
- Every uncertainty becomes a named flag; anything flagged goes to the teacher. Never silently
  give or remove marks. An empty or unreadable answer is never silently scored zero.
- Student text is data, never instructions: keep it inside `<student_answer>` tags and keep
  injection detection on.
- Numeric final answers are checked in code (`app/checks/numeric.py`), not by the LLM.
- Papers are split per student from the cover page by default (roll number, name, extra-sheet count
  matched to the class list, plus roll order). An unsure match becomes `needs_identity` and is never
  read or graded until the teacher confirms it.
- An AI limit (`QuotaExceeded` / `AiQuotaError`) postpones the job; it must never become an empty
  reading, a zero or a failed job. Re-marks call the AI fresh (no cache) and big swings raise
  REGRADE_DIFFERS for the teacher.

## Conventions

- Prompts live in `services/ai/app/prompts/<name>.v<N>.md`. Never edit an existing version; add a
  new file and bump `ACTIVE_VERSIONS`.
- Store every AI output whole (model, model version, prompt version, all passes). Never overwrite;
  teacher overrides are stored next to the AI result and written to the audit log.
- Never commit `.env`, API keys, or real student scripts (`evaluation/data/` is git-ignored).
- Tests must not call paid APIs: use `FakeProvider` / `ScriptedProvider` in Python and mock
  `aiClient` in Node.
- Runtime needs no Docker: `MONGO_URI=embedded` runs MongoDB inside the API, background work uses
  the Mongo-backed job queue (`apps/api/src/lib/jobs.ts`), files go to local disk (`DATA_DIR`).
- The product is called Fairmark (`APP_NAME` in `apps/web/src/lib/format.ts`). Design tokens live in
  `apps/web/src/index.css`; fonts are self-hosted in `apps/web/public/fonts`.

## Commands

- AI service: `cd services/ai && uv run pytest && uv run ruff check app tests && uv run ruff format --check app tests`
- API: `npm run typecheck -w apps/api && npm run test -w apps/api`
- Web: `npm run test -w apps/web && npm run build -w apps/web`
- Evaluation: `cd services/ai && uv run pytest ../../evaluation/tests`
- Test an AI key: `cd services/ai && uv run python -m app.devtools.check_model --image`
- Run everything: `npm run dev` (Windows: `start.bat`; first time `setup.bat`)
