# Evaluation (Module 7)

Scripts that measure how well Fairmark reads and marks, for the report's results chapter. They run
the AI service's own code in-process, so what is measured is exactly what the app does.

Real student data goes in `evaluation/data/`, which is git-ignored. Results are written to
`evaluation/data/results/`. Never commit either.

## 1. Marking: pipeline vs baselines vs teacher

```bash
cd services/ai
uv run python ../../evaluation/run_grading.py                               # sample dataset
uv run python ../../evaluation/run_grading.py ../../evaluation/data/real.json
```

Systems compared on every answer:

| System | What it is |
| --- | --- |
| `pipeline` | The full Fairmark marker: locked rubric, per-point evidence, 3 shuffled passes, checks |
| `single_pass` | Ablation: one pass, no judge |
| `keyword_overlap` | The keyword-matching approach the project argues against |
| `naive_llm` | One prompt "mark this out of N" (only with a real model) |
| `second_teacher` | Human baseline, when the dataset has a `teacher2` mark |

Reported: Quadratic Weighted Kappa (QWK), mean absolute error (MAE), exact and within-1 agreement,
Pearson correlation, the share of answers sent to the teacher (deferral rate), accuracy on the
answers that were not deferred, and error by kind of answer (paraphrase, keyword stuffing,
misconception, padded, poor English, injection, empty).

`datasets/os_sample.json` is a **synthetic** 22-answer set written by the team to exercise the
harness. With `AI_PROVIDER=fake` the numbers only prove the harness runs. For the report, replace
it with real anonymised scripts marked independently by two teachers, in the same format.

### Re-marking stability

```bash
uv run python ../../evaluation/run_grading.py --stability 5
```

Marks every answer 5 times, fresh each time (no cache), and reports how often the total stays the
same, the average and biggest swing, the share of "big" swings (more than 1 mark or 10% of the
question, the same rule as the app's REGRADE_DIFFERS check) and how often the review decision
changes between runs. With `AI_PROVIDER=fake` every run is identical, so use a real model.

## 2. Reading: scan pipeline and handwriting reader

```bash
cd services/ai
uv run python ../../evaluation/run_ocr.py                     # generates synthetic pages first
uv run python ../../evaluation/run_ocr.py ../../evaluation/data/real_pages --limit 10
```

For each page: did it pass the quality check, was the cover QR code read, and (with a vision
model) the character and word error rates of the reading against the true text, and whether the
two readings disagreed so the teacher would be asked to check. Pages are grouped by photo quality.

A real page folder needs the images plus a `truth.json`, same format as `samples/truth.json`:

```json
{"pages": [{"file": "p01.jpg", "severity": "phone", "roll_no": "233101", "cover": true,
            "answers": {"1": "the exact text the student wrote for question 1"}}]}
```

Offline result (no AI model): quality check passes 6/6 scan and 6/6 normal phone photos and
rejects 6/6 bad photos; the cover QR is read on 6/6 usable covers.

## Still to do for the results chapter

- Collect 30–50 real scripts, anonymise them, and have two teachers mark them independently.
- Run both scripts with a real model (Gemini free tier first), then with Ollama locally.
- Public datasets for the marker alone: Mohler, SciEntsBank (SemEval-2013), ASAP-SAS. Convert them
  to the dataset format above.
- Ablations beyond single-pass: no evidence check, no second reader.

## Tests

```bash
cd services/ai && uv run pytest ../../evaluation/tests
```

No paid APIs are called: the tests use the offline stand-in and scripted model answers.
