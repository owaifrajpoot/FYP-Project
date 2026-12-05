/**
 * In-app help: what each screen is for, what to do there, and fixes for common problems.
 * Shown in the "Help" panel on every page and collected on the Help page.
 * Written for a teacher using Fairmark for the first time: short, plain words, no jargon.
 */

export interface HelpTopic {
  title: string;
  /** One or two sentences: what this screen is for. */
  purpose: string;
  /** What to do here, in order. */
  steps: string[];
  /** Common problems and how to fix them. */
  problems: { q: string; a: string }[];
}

export const HELP: Record<string, HelpTopic> = {
  dashboard: {
    title: "Dashboard",
    purpose: "Your starting point. It shows what needs you right now across all your exams.",
    steps: [
      "Start a new exam with \"New exam\", or open one from the list.",
      "The coloured cards show work waiting for you: papers to confirm, transcripts to check, marks to review.",
      "Click a card to go straight to that work.",
    ],
    problems: [
      { q: "The numbers don't change.", a: "Marking runs in the background. Numbers update every few seconds; long uploads can take several minutes." },
    ],
  },
  exams: {
    title: "Exams",
    purpose: "All your exams. Each exam holds its questions, rubrics, class list, scanned papers and results.",
    steps: ["Click \"New exam\" and give it a title (and course code if you like).", "Open the exam and follow its checklist from top to bottom."],
    problems: [{ q: "I can't see a colleague's exam.", a: "Each teacher sees only their own exams. Ask them to share results as an Excel file." }],
  },
  questions: {
    title: "Questions",
    purpose: "Add each theory question with its marks and your model answer. The model answer is what the AI uses to suggest a rubric.",
    steps: [
      "Click \"Add question\". Use the same number as on the question paper (1, 2, 3…).",
      "Write the question, its total marks, and a good model answer.",
      "Then open \"Rubric\" for each question and lock it. Papers are only marked with a locked rubric.",
    ],
    problems: [
      { q: "The question numbers on the paper are like 21–35.", a: "Use those same numbers. The AI looks for the numbers students write next to their answers." },
      { q: "A question has a diagram.", a: "The AI marks the written part. Answers with drawings are flagged so you can mark the drawing yourself." },
    ],
  },
  rubric: {
    title: "Rubric",
    purpose:
      "The rubric is the marking scheme: the points an answer must make and the marks for each. Every paper is marked against the same locked rubric, so paper 1 and paper 60 get the same standard.",
    steps: [
      "Click \"Draft the rubric with AI\". It suggests points from your model answer.",
      "Edit the points: wording, marks, \"accept also\" phrasings, and common mistakes to watch for.",
      "Use the point type \"any valid example\" when students may give different correct examples.",
      "When you're happy, click \"Lock rubric\". After locking it can't change; editing makes version 2.",
    ],
    problems: [
      { q: "\"Points don't add up\"", a: "The marks of all points must add up to the question's total marks." },
      { q: "Drafting with AI fails.", a: "Check the banner at the top: the AI may be at its daily limit, or not set up. You can always write the points yourself." },
      { q: "I locked it with a mistake.", a: "Click \"Edit as new version\", fix it and lock again. Papers already marked keep the old version unless you re-mark them." },
    ],
  },
  students: {
    title: "Students (class list)",
    purpose:
      "The list of students who sat this exam. Fairmark reads the roll number and name on each paper and matches it to this list.",
    steps: [
      "Click \"Upload class list\" and choose the Excel (.xlsx) or CSV file from your department. It needs a roll number column and a name column; the order doesn't matter.",
      "Or add students one by one.",
      "Check that roll numbers are exactly as students write them (for example 233101, or BSCS-2023-101).",
    ],
    problems: [
      { q: "\"The file could not be read\"", a: "Open it in Excel and save as Excel Workbook (.xlsx) or CSV. Old .xls files don't work." },
      { q: "Some rows were skipped.", a: "Each row needs both a roll number and a name. The message lists the rows that were skipped." },
    ],
  },
  scripts: {
    title: "Scripts (upload scanned papers)",
    purpose: "Upload the scanned answer papers. One PDF can hold the whole class. Fairmark splits it into one paper per student, reads the handwriting and marks it.",
    steps: [
      "Sort the papers by roll number and scan them in one go (200–300 DPI). Extra sheets stay right behind their main answer book.",
      "Choose how to split the file. Normally keep \"Read the cover pages\": names and roll numbers are read from each paper.",
      "Upload the PDF. Progress shows here; you can leave the page, it carries on.",
      "When it's done, confirm any papers on \"Who is this?\", check flagged transcripts, then review marks.",
    ],
    problems: [
      { q: "\"This file was already uploaded\"", a: "The same file would be read and marked twice. Open the existing papers instead, or upload anyway if you really mean to." },
      { q: "\"Page cannot be read: blurry / too dark\"", a: "Rescan that page and upload it as a separate file, then join it to the right paper, or type the answer in the transcript check." },
      { q: "\"Needs a real AI model\"", a: "Reading names needs an AI key. Ask your administrator, or use \"QR cover sheets\" or \"Every N pages\" for now." },
      { q: "It's been waiting a long time", a: "Look at the banner at the top. On a free AI plan the daily limit can pause marking; it continues by itself later." },
    ],
  },
  identity: {
    title: "Who is this? (confirm students)",
    purpose:
      "Papers where the name, roll number, order or sheet count didn't agree. Fairmark gives its best guess; you confirm. Papers that matched clearly don't appear here.",
    steps: [
      "Look at the cover page image on the left and what was read.",
      "If the suggested student is right, click \"Confirm\". If not, pick the right student from the list.",
      "If this is really an extra sheet of the paper before it, click \"Join to previous paper\".",
      "Students listed under \"No paper found\" were probably absent. Check the scan if you expected their paper.",
    ],
    problems: [
      { q: "The right student isn't in the list.", a: "Add them on the Students tab first, then come back." },
      { q: "\"Cover says 2 extra sheets but 1 was found\"", a: "An extra sheet may be missing from the scan, or it was attached to another paper. Check the pages, then confirm." },
    ],
  },
  review: {
    title: "Review",
    purpose: "Papers that need your eyes first: low confidence, warnings, or answers the AI wasn't sure about. Confident papers can be approved together.",
    steps: [
      "Open each paper in the list, check the marks and evidence, change anything you disagree with, and approve it.",
      "When only confident, warning-free papers are left, use \"Approve all confident\".",
    ],
    problems: [{ q: "Should I trust confident papers?", a: "Open a few to spot-check. You are the marker of record; approving means you accept the marks." }],
  },
  script: {
    title: "Checking one paper",
    purpose:
      "One student's paper: the scanned page next to what was read, and every rubric point with its marks and the student's own words as evidence (highlighted).",
    steps: [
      "If a transcript is flagged, compare it with the scan, fix the words, and confirm. Marking only uses confirmed text.",
      "For each point: read the highlighted evidence and the reason. Change the mark if you disagree, and write why.",
      "Warnings explain doubts: the three marking passes disagreed, the quote wasn't found, the answer talks to the examiner, and so on.",
      "When everything looks right, click \"Approve\". Approved marks can't be changed by the AI.",
    ],
    problems: [
      { q: "\"Re-marking changed this answer\"", a: "The same answer was marked again and the marks moved a lot. Look at both results and choose which one stands." },
      { q: "The text has words in [brackets].", a: "[?word?] means the AI wasn't sure; [illegible] means it couldn't read it. Fix them in the transcript." },
      { q: "\"The answer addresses the examiner\"", a: "The student wrote something like \"please give full marks\". It is never marked automatically: check the marks yourself." },
    ],
  },
  consistency: {
    title: "Fairness check",
    purpose: "Pairs of answers to the same question that say nearly the same thing but got clearly different marks. This catches unfairness between paper 1 and paper 60.",
    steps: ["Read both answers side by side.", "Change a mark if one is wrong, or click \"The difference is fair\" if it's justified."],
    problems: [{ q: "It's empty.", a: "Good news: no similar answers with different marks were found (it runs after marking)." }],
  },
  results: {
    title: "Results",
    purpose: "Marks for the whole class: totals, averages per question and the spread of marks.",
    steps: ["Approve all papers first so the results are final.", "Download the Excel award list or CSV for your records."],
    problems: [{ q: "Some totals are missing.", a: "Those papers aren't marked yet: check the Scripts and Review tabs." }],
  },
  activity: {
    title: "Activity",
    purpose: "Everything that happened in this exam, and who did it: uploads, mark changes with reasons, approvals. Nothing can be deleted from it.",
    steps: ["Use it to answer \"who changed this mark and why?\""],
    problems: [],
  },
  sheets: {
    title: "QR answer sheets (optional)",
    purpose: "Printable cover sheets with a QR code per student. Only needed if you choose \"QR cover sheets\" when uploading; normal answer books work without them.",
    steps: ["Print the sheets and hand each student their own sheet in the exam."],
    problems: [],
  },
  admin: {
    title: "System overview",
    purpose: "Health of the AI service, the database and background work, plus today's AI usage.",
    steps: ["Check the AI model in use and today's requests.", "Retry failed jobs once the cause is fixed."],
    problems: [
      { q: "\"Development stand-in\"", a: "No AI key is set, so handwriting can't be read. Add a key in the .env file (see the Help page) and restart." },
      { q: "AI paused", a: "The free daily limit was reached. Work resumes automatically, or add a second key / a paid plan." },
    ],
  },
  users: {
    title: "Users",
    purpose: "Teacher and administrator accounts.",
    steps: ["Add a teacher: a temporary password is shown once; give it to them privately.", "Deactivate accounts that should no longer sign in."],
    problems: [],
  },
  adminsettings: {
    title: "Marking settings",
    purpose: "Rules for every exam: how strict the review threshold is, how many marking passes, how uploads are split, and whether saved AI answers are reused.",
    steps: ["Keep 3 passes and the default threshold unless you have a reason to change them."],
    problems: [{ q: "We're running out of free AI requests.", a: "Keep \"Reuse saved AI answers\" on; it makes re-running the same papers free." }],
  },
  audit: { title: "Audit log", purpose: "Every important action across the system. Entries can't be edited or deleted.", steps: [], problems: [] },
  account: { title: "Account settings", purpose: "Your name, department and password.", steps: [], problems: [] },
};

/** Which help topic belongs to a page address. */
export function helpTopicFor(pathname: string): string {
  const p = pathname.replace(/\/+$/, "");
  if (p === "/dashboard") return "dashboard";
  if (p === "/exams") return "exams";
  if (/\/questions\/[^/]+\/rubric$/.test(p)) return "rubric";
  if (/\/exams\/[^/]+\/scripts\/[^/]+$/.test(p)) return "script";
  const tab = p.match(/^\/exams\/[^/]+\/([a-z-]+)$/)?.[1];
  if (tab === "answer-sheets") return "sheets";
  if (tab && HELP[tab]) return tab;
  if (/^\/exams\/[^/]+$/.test(p)) return "questions";
  if (p === "/admin") return "admin";
  if (p === "/admin/users") return "users";
  if (p === "/admin/settings") return "adminsettings";
  if (p === "/admin/audit") return "audit";
  if (p === "/settings") return "account";
  return "dashboard";
}

/** Meanings of the warnings teachers see. */
export const FLAG_HELP: { code: string; label: string; meaning: string }[] = [
  { code: "NEEDS_IDENTITY", label: "Confirm student", meaning: "The name, roll number, order or extra-sheet count didn't agree. Confirm on \"Who is this?\"." },
  { code: "PASS_DISAGREEMENT", label: "Passes disagree", meaning: "The three marking passes gave different marks. The middle mark is used; check it." },
  { code: "EVIDENCE_NOT_FOUND", label: "Quote not found", meaning: "The AI quoted words that aren't in the student's answer. The mark is not trusted until you check." },
  { code: "LOW_CONFIDENCE", label: "Low confidence", meaning: "The AI wasn't sure about this point." },
  { code: "JUDGE_DISAGREES", label: "Second opinion differs", meaning: "A second AI model would give a different mark." },
  { code: "MEANING_MISMATCH", label: "Quote doesn't fit", meaning: "The quoted words don't seem to express the rubric point." },
  { code: "INJECTION_SUSPECTED", label: "Talks to the examiner", meaning: "The answer contains text like \"give full marks\". Never marked automatically." },
  { code: "EMPTY_ANSWER", label: "No answer", meaning: "Nothing was found for this question. Check the scan: it may be on another page." },
  { code: "NUMERIC_OVERRIDE", label: "Number checked in code", meaning: "A numeric final answer was checked by calculation instead of by the AI." },
  { code: "UNIT_MISSING", label: "Unit missing", meaning: "A numeric answer has no unit where one is expected." },
  { code: "UNUSABLE_PAGE", label: "Unreadable page", meaning: "A page was too blurry, dark or small. Rescan it or type the answer." },
  { code: "READINGS_DIFFER", label: "Readings differ", meaning: "The two readings of the handwriting differed. Check the transcript against the scan." },
];
