# Debuggers' Arena — Debugging Contest Platform

A complete debugging-contest site where participants **edit buggy code directly in an
in-browser editor**, run it against a real Java/Python execution service, and get
auto-graded by comparing program output to an expected output — all under a single
overall contest timer.

- **`index.html`** — participant registration (Name, Register Number, Department)
- **`questions.html`** — the contest itself: one debugging challenge at a time, with a
  code editor, a Run button, and Previous/Next navigation
- **`admin.html`** — password-only dashboard: create/edit/delete questions, set the
  contest duration, view internal score rankings and every submission
- **`Code.gs`** — the backend. Runs inside Google Apps Script and reads/writes a
  Google Sheet directly, so **your data lives in Sheets with no server to host.**

No build step — it's plain HTML/CSS/JS. Host the folder anywhere static (GitHub Pages,
Netlify, Vercel, or just open `index.html` locally once the backend is live).

**Code execution** is done client-side via [Piston](https://github.com/engineer-man/piston)
(`emkc.org/api/v2/piston`), a free, public, no-API-key code execution API that supports
Java and Python. This means Run calls go straight from the participant's browser to
Piston — Apps Script is never involved in execution (it has no ability to run
arbitrary code). See **"About the code execution service"** below for the tradeoffs.

---

## 1. Create the Google Sheet + backend (10 minutes)

1. Go to [sheets.google.com](https://sheets.google.com) and create a new blank spreadsheet. Name it e.g. **"Debugging Contest Data"**.
2. In the sheet, open **Extensions → Apps Script**.
3. Delete the default `myFunction() {}` code, then paste in the entire contents of **`Code.gs`** from this project.
4. Click **Save** (disk icon), name the project **"Debuggers Arena API"**.
5. In the function dropdown at the top, select **`setup`** and click **Run**.
   - The first run will ask you to authorize the script — click through **Review permissions → (your account) → Advanced → Go to project (unsafe) → Allow**. This is normal for your own scripts.
   - This creates three tabs: `Users`, `Questions`, `Submissions`, and sets a default `ADMIN_PASSWORD` and 60-minute contest duration.
6. Set your real admin password:
   - Click the **gear icon (Project Settings)** in the left sidebar.
   - Scroll to **Script Properties → Add script property**.
   - Key: `ADMIN_PASSWORD`   Value: *(a password only you know)*
   - Click **Save script properties**.

> **⚠️ If you're upgrading from an older version of this project:** the sheet schema changed completely in this update (participants are now keyed by Register Number instead of email, and Questions has a lot of new columns). Old `Users`/`Questions`/`Submissions` tabs are **not compatible**. Easiest path: create a fresh spreadsheet and follow the steps above, or rename your old tabs (e.g. `Users_old`) and re-run `setup()` to generate clean ones.

## 2. Deploy it as a web app

1. Back in the Apps Script editor, click **Deploy → New deployment**.
2. Click the gear next to "Select type" and choose **Web app**.
3. Configure:
   - **Execute as:** Me
   - **Who has access:** Anyone
4. Click **Deploy**, authorize again if asked.
5. Copy the **Web app URL** it gives you (ends in `/exec`).

> Whenever you edit `Code.gs` later, use **Deploy → Manage deployments → ✏️ Edit → New version → Deploy** so the live URL picks up your changes.

## 3. Connect the frontend

1. Open `config.js` in this project.
2. Replace the URL with the one you copied:
   ```js
   const CONFIG = {
     API_URL: "https://script.google.com/macros/s/AKfycb.../exec"
   };
   ```
3. Save. That's it — `index.html`, `questions.html`, and `admin.html` all read this one file.

## 4. Run it

- **Locally:** just open `index.html` in a browser.
- **Hosted:** drag the whole folder into [Netlify Drop](https://app.netlify.com/drop), or push it to a GitHub repo and enable **GitHub Pages**. Any static host works.

## 5. Set the contest duration

1. Go to `admin.html`, log in, open the **Contest Timer** tab.
2. Enter the total duration in minutes (e.g. 60) and **Save duration**.
3. This is a single overall timer that applies to **all questions collectively** — it starts the moment a participant opens `questions.html` for the first time and counts down regardless of which question they're on. When it hits zero, their contest is auto-submitted with whatever they have.

## 6. Add your questions

Go to `admin.html` → **Questions** → **+ New question**. Each question has:

| Field | Purpose |
|---|---|
| Title / Description | Shown at the top of the challenge |
| Problem Statement | The full write-up |
| Input Format / Output Format / Constraints | Optional detail sections |
| Sample Input | Fed to the program as **stdin** when the participant clicks Run |
| Sample Output | **This is also the auto-grading target** — the program's stdout must match this exactly (trailing whitespace ignored) for the question to be marked correct |
| Programming Languages Supported | Check Java, Python, or both — participants get a language switcher for whichever you check |
| Buggy Code — Java / Python | The starter code loaded into the editor for each supported language. **Java code must define `public class Main`** (Piston compiles it as `Main.java`) |
| Points | Awarded once, only if the Run output matches Sample Output |

Save — it appears immediately on `questions.html`.

**Grading is single-test-case**, based on Sample Output. If you need hidden test cases beyond what's shown to participants, that's a bigger extension (ask if you want it added — it would mean adding a separate hidden `ExpectedOutput` field and possibly multiple input/output pairs).

## How the contest works for participants

1. **Register** with Name, Register Number, and Department (no email/password — Register Number is the unique ID; re-entering the same one resumes their existing session/score).
2. Landing on `questions.html` **starts their contest clock** — a single countdown for the whole contest, shown in a sticky bar at the top.
3. Each question shows the problem details on the left and a **CodeMirror editor** (with syntax highlighting) pre-loaded with the buggy code on the right, plus a language switch if multiple languages are supported.
4. **Run** sends the code to Piston, which compiles/executes it and returns stdout, stderr, and compile errors. The output panel shows:
   - Program output on success
   - Compilation errors (Java) or syntax/runtime errors (Python) on failure
5. After a run, output is compared to Sample Output — marked **✓ Correct** or **✕ Incorrect** (with an expected-vs-actual diff shown inline). Participants can navigate freely with **Previous / Next** or the numbered pager regardless of correctness; edits and run results are auto-saved as they move around (survives a page refresh via `sessionStorage`).
6. On the **last question**, a **Submit Contest** button appears instead of Next. Submitting sends every question's final code + output to the backend, which grades everything server-side (never trusting client-reported correctness), stores per-question rows in `Submissions`, updates the participant's row in `Users` (score, submission time, status), and shows a final score screen.
7. **Switching tabs, minimizing the window, or the timer hitting zero** all trigger the same auto-submit-and-lock flow as a manual submit.

## About the code execution service

Run uses **Piston** (`emkc.org`), a free public API — no signup, no key, supports Java and Python out of the box.

- **While a participant is working**, Run calls go straight from their browser to Piston, so feedback is instant.
- **At final submission**, the Apps Script backend independently re-executes every answer against Piston itself (server-to-server) and grades on *that* result — it never trusts the output the browser reported. This closes the obvious cheat of editing browser storage to fake a "Correct" result.
- It's a **shared public service** with its own rate limits; under heavy simultaneous load (e.g. 100+ participants all hitting Run in the same second) you may see slower responses or occasional failures. For a small-to-medium event this is normally fine.
- There's no SLA/uptime guarantee — if you need guaranteed availability for a high-stakes event, consider self-hosting Piston (it's open source, Docker-based) or switching to a paid judge like **Judge0** (needs an API key). The Piston calls are isolated in one place on the client (`Piston` object in `questions.html`) and one place on the backend (`pistonRun()` in `Code.gs`), so swapping providers later is a contained change in two spots.
- Execution timeouts and memory limits are Piston's defaults; there's currently no per-question override.
- **Apps Script execution limit:** `submitContest` re-runs every question sequentially against Piston, which takes a few seconds per question. For very large question sets (dozens of questions) this could approach Apps Script's ~6-minute execution cap per request — fine for a typical 5–20 question contest, but worth knowing if you're planning something much bigger.

## How data flows

```
participant browser  →  fetch(POST)             →  Apps Script web app  →  Google Sheet
participant browser  →  fetch(POST) code+stdin   →  Piston (instant feedback while working)
                                                        ↑
Apps Script web app   →  UrlFetchApp(POST) code+stdin  ┘  (re-verifies every answer at submitContest)
admin browser         →  fetch(POST) + ADMIN_PASSWORD  →  Apps Script web app  →  Google Sheet
```

- `Users` sheet: one row per participant — Register Number, Name, Department, registration time, score, contest start time, submission time, status.
- `Questions` sheet: the full question bank, including per-language starter code. Sample Output is intentionally visible to participants (it doubles as the grading target).
- `Submissions` sheet: one row per question per participant, written at final submission — code, output, correct/incorrect, points, timestamp. This is your audit trail and powers the admin **Submissions** tab.

## Troubleshooting "Failed to fetch"

This means the browser's `fetch()` never got back a valid response at all — almost always one of:

1. **`config.js` still has the placeholder, or an old URL.** Confirm `API_URL` ends in `/exec`, not `/dev`.
2. **The deployment's access isn't "Anyone".** Deploy → Manage deployments → ✏️ Edit → confirm **Who has access** is **Anyone**.
3. **You edited `Code.gs` but didn't ship a new version.** Deploy → Manage deployments → ✏️ Edit → **New version** → Deploy.
4. **`setup()` was never run (or failed).** Run it from the function dropdown and check the execution log.
5. **Sanity check:** paste your `/exec` URL directly into a browser tab — you should see `{"status":"ok",...}`.

If **Run** specifically fails ("Couldn't reach the code execution service" / "Execution failed"), that's Piston, not your Apps Script backend — check your internet connection first, then try again after a few seconds (transient rate limiting).

## Notes & things you may want to extend

- **Grading is exact-output-match** (trailing whitespace ignored, case-sensitive) against Sample Output — good for deterministic programs. Non-deterministic output (timestamps, random values) will never match; avoid those in questions meant for auto-grading.
- **Admin auth** is a single shared password checked server-side on every admin request — fine for one event; for multiple admins with individual accounts you'd want real auth (e.g. Google OAuth via Apps Script's `Session.getActiveUser()`).
- **Tab-switch / timer-expiry lockout** is enforced client-side (unavoidable for a static frontend), but **grading itself is always independently re-verified server-side** in `submitContest` — see "About the code execution service" above.
- **Rate limits:** Apps Script web apps handle moderate concurrent traffic well but aren't built for thousands of simultaneous requests — plenty for a typical campus/company debugging event. Piston has its own separate limits — see above.
