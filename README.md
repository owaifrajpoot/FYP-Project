# Fairmark: AI-Based Subjective Exam Checking System

Final Year Project, Department of Computer Science, Air University Multan (Session 2023–2027).
Owaif Amir (233586) and Abdullah Altaf (233558).

Teachers mark subjective answers inconsistently over a long marking session, and naive AI marking
matches keywords instead of meaning. Fairmark reads handwritten theory answers, marks every script
against the same **locked rubric**, judges **meaning**, shows the **student's own words as
evidence** for every mark, cross-checks itself, and leaves the **final decision with the teacher**.

## Run it on Windows (first time)

You need [Node.js 22 LTS](https://nodejs.org) and an internet connection. Then, in this folder:

1. Double-click **`setup.bat`**. It installs [uv](https://docs.astral.sh/uv/) (which brings Python
   3.12 with it), all Node and Python packages, and creates a `.env` file with fresh secrets.
2. Double-click **`start.bat`**. It starts the three parts and opens http://localhost:5173.
   The first start downloads a local MongoDB (about 70 MB) once; no MongoDB, Docker or Redis
   install is needed.
3. Sign in with a demo account (created automatically on an empty database):
   - Teacher: `teacher@examchecker.test` / `Teacher@12345`
   - Admin: `admin@examchecker.test` / `Admin@12345`

On macOS or Linux, or from a terminal: `npm run setup` once, then `npm run dev`.

### Use a real AI model

Out of the box `AI_PROVIDER=fake` is an offline stand-in that marks by word overlap and **cannot
read handwriting**; it exists so the app runs without a key. For real reading and marking, open
`.env` and set:

```bash
AI_PROVIDER=gemini
GEMINI_API_KEY=your-key   # free key: https://aistudio.google.com/apikey
```

Restart `start.bat`. `openai`, `anthropic` and `ollama` (free local models) work the same way.
Keep keys in `.env` only; never commit it or paste keys into chats. Use anonymised or test scripts
with free API tiers, because some free tiers may use submitted data.

## What a teacher does

1. **Create an exam** and add questions with model answers.
2. **Draft a rubric with AI**, edit it, and **lock** it. Locked rubrics never change; edits make a
   new version.
3. **Add the class list** (CSV import or one by one) and **print answer sheets**: each cover sheet
   carries a QR code with the exam and roll number.
4. **Upload the scanned stack** as one PDF (scanner or a phone app like CamScanner). Pages are
   quality-checked, straightened, split per student by QR code and read twice by the AI.
5. **Check transcripts** where the two readings disagreed or the AI was unsure.
6. **Review marks**: every rubric point shows the quoted evidence, three marking passes, the
   confidence and any warning. Change a mark with a reason, then approve the script.
   Confident, unflagged scripts can be approved together.
7. **Fairness check**: similar answers that received different marks are shown side by side.
8. **Results**: statistics, distribution, and Excel/CSV export.

Admins also get a system overview (AI, database, background jobs), user management, marking
settings (review threshold, number of passes, page split) and the audit log.

## How it is built

| Part | Folder | Technology |
| --- | --- | --- |
| Web app | `apps/web` | React 19, Vite, TypeScript, Tailwind CSS 4, TanStack Query |
| Web API (logic, database, jobs) | `apps/api` | Node.js 22, Express 5, TypeScript, Mongoose, Zod |
| AI service (images, reading, rubric, grading, checks) | `services/ai` | Python 3.12, FastAPI, OpenCV, PyMuPDF |
| Evaluation (results chapter) | `evaluation` | Python |
| Report and literature review | `docs` | |

Node owns the business logic and the database. The Python AI service is **stateless**: it receives
work, returns results, and never touches the database. Long work (reading pages, marking) runs in a
background job queue stored in MongoDB, so no Redis is needed. Uploaded files are stored on local
disk under `data/`.

### The eight cross-checks

1. Two independent readings of every page, compared word by word.
2. Three marking passes per answer with the rubric order shuffled; the median mark is used.
3. Optional second-model judge for uncertain points.
4. Every quoted piece of evidence must actually appear in the student's answer.
5. Meaning check between the evidence and the rubric point (embeddings).
6. Rule checks: numbers are checked in code, empty answers are never silently scored zero.
7. Class consistency: similar answers with different marks are surfaced.
8. Prompt-injection detection: student text is data, never instructions.

## Tests

```bash
cd services/ai && uv run pytest                  # AI service
npm run test -w apps/api                         # API (downloads an in-memory MongoDB on first run)
npm run test -w apps/web && npm run build -w apps/web
cd services/ai && uv run pytest ../../evaluation/tests   # evaluation toolkit
```

GitHub Actions runs all of them, plus an end-to-end test of the scanned-script pipeline, on every push.

## Evaluation

```bash
npm run eval:grading   # pipeline vs keyword matching vs teacher (QWK, MAE, agreement)
npm run eval:ocr       # quality checks, QR codes and reading accuracy (CER/WER) on test pages
```

See [`evaluation/README.md`](evaluation/README.md). Real numbers need a real AI model in `.env`.

## Docker (optional)

`docker compose up --build` runs MongoDB, the AI service, the API and the web app in containers.

## Rules that keep the project sound

- **Never commit real student data or API keys.** `.env`, `data/` and `evaluation/data/` are git-ignored.
- **A locked rubric never changes.** Edits after locking create a new version.
- **Nothing the AI produces is overwritten.** Every grading result is stored whole; teacher
  overrides are stored next to it and logged.
- **Prompts are versioned.** Never edit a prompt file; add a new version (see `services/ai/README.md`).
