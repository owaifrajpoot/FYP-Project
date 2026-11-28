# Evaluation (Module 7, Iteration 5)

Scripts that prove the system works, for the report's results chapter. They will run the same
pipeline code as the app.

Planned experiments:

- **Human baseline:** two teachers mark the same 30–50 real scripts independently.
- **Comparison:** naive LLM prompt vs. our pipeline (single pass, full, local models) vs. teachers.
- **Metrics:** Quadratic Weighted Kappa, mean absolute error, exact and ±1 agreement, reading
  error rates (CER/WER), deferral rate, review time, cost per script.
- **Ablations:** no rubric lock, no evidence check, no multi-pass, no second reader.
- **Robustness:** paraphrases, poor-English rewrites, padded answers, injection attempts.
- **Public datasets** for the grading engine alone: Mohler, SciEntsBank (SemEval-2013), ASAP-SAS.

Real student data goes in `evaluation/data/`, which is git-ignored. Never commit it.
