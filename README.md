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
GEMINI_MODEL=gemini-3.1-flash-lite
```

Restart `start.bat`. `openrouter` (one key, many free models), `openai`, `anthropic` and `ollama`
(free local models) work the same way; see `.env.example`. To test a key before using the app:
`cd services/ai && uv run python -m app.devtools.check_model --image`.

Free plans have daily limits. Fairmark paces its calls, reuses answers it already has (the same
page or answer is never sent to the AI twice), and when a daily limit is reached it pauses, shows a
banner, and carries on by itself after the reset. A limit never turns into a zero mark or an empty
transcript.
Keep keys in `.env` only; never commit it or paste keys into chats. Use anonymised or test scripts
with free API tiers, because some free tiers may use submitted data.

## What a teacher does

1. **Create an exam** and add questions with model answers.
2. **Draft a rubric with AI**, edit it, and **lock** it. Locked rubrics never change; edits make a
   new version.
3. **Add the class list**: upload the Excel or CSV file (roll number and name) or paste it.
4. **Upload the scanned stack** as one PDF (scanner or a phone app like CamScanner), sorted by roll
   number. Pages are quality-checked, straightened and read twice by the AI. Papers are split per
   student by reading the cover page: the roll number, the name and the number of extra sheets the
   student wrote are matched to the class list, together with the roll-number order. Any university's
   answer book works. (Printed QR cover sheets and "every N pages" are also available.)
5. **Confirm unsure students** on "Who is this?": a paper whose clues don't agree is never guessed;
   it waits, with its cover image, until the teacher picks the student.
6. **Check transcripts** where the two readings disagreed or the AI was unsure.
7. **Review marks**: every rubric point shows the quoted evidence, three marking passes, the
   confidence and any warning. Change a mark with a reason, then approve the script.
   Confident, unflagged scripts can be approved together. If a paper is marked again and the marks
   move a lot, both results are shown side by side and the teacher decides (REGRADE_DIFFERS).
8. **Fairness check**: similar answers that received different marks are shown side by side.
9. **Results**: statistics, distribution, and Excel/CSV export.

Each exam shows a checklist with the next step, every screen has a Help button, and the Help page
covers scanning tips, what each warning means and setting up the AI. Uploading the same file twice
asks first.

Admins also get a system overview (AI, AI usage today, database, background jobs), user management,
marking settings (review threshold, number of passes, how files are split, answer reuse) and the
audit log.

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
cd services/ai && uv run python ../../evaluation/run_grading.py --stability 5   # re-marking swing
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
