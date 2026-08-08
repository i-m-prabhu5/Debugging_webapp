/**
 * DEBUGGERS' ARENA — backend
 * ---------------------------------------------------------
 * Bind this script to a Google Sheet (Extensions > Apps Script),
 * run `setup()` once to create the tabs, set an ADMIN_PASSWORD
 * script property, then deploy as a Web App. Full steps in
 * README.md.
 *
 * Identity model: participants are identified by RegisterNumber
 * (not email). Contest duration is a single admin-configurable
 * value (minutes) applied once per participant from the moment
 * they open the questions page (Users.ContestStartTime).
 */

const SHEET_USERS = "Users";
const SHEET_QUESTIONS = "Questions";
const SHEET_SUBMISSIONS = "Submissions";

const DEFAULT_CONTEST_MINUTES = 60;

/* =========================================================
   ENTRY POINTS
   ========================================================= */
function doGet(e) {
  return jsonOut({ status: "ok", message: "Debuggers' Arena API is running" });
}

function doPost(e) {
  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonOut({ success: false, message: "Invalid request body" });
  }

  const action = data.action;
  let result;
  try {
    switch (action) {
      case "register": result = registerUser(data); break;
      case "getContestConfig": result = getContestConfig(); break;
      case "startContest": result = startContest(data); break;
      case "getQuestions": result = getQuestions(); break;
      case "runCode": result = runCodeAction(data); break;
      case "submitContest": result = submitContest(data); break;

      case "adminLogin": result = adminLogin(data); break;
      case "adminGetQuestions": result = adminGetQuestions(data); break;
      case "adminCreateQuestion": result = adminCreateQuestion(data); break;
      case "adminUpdateQuestion": result = adminUpdateQuestion(data); break;
      case "adminDeleteQuestion": result = adminDeleteQuestion(data); break;
      case "adminGetUsers": result = adminGetUsers(data); break;
      case "adminGetSubmissions": result = adminGetSubmissions(data); break;
      case "adminGetSettings": result = adminGetSettings(data); break;
      case "adminSaveSettings": result = adminSaveSettings(data); break;

      default: result = { success: false, message: "Unknown action: " + action };
    }
  } catch (err) {
    result = { success: false, message: err.message };
  }
  return jsonOut(result);
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* =========================================================
   SETUP — run this once from the Apps Script editor
   ========================================================= */
function setup() {
  // This script is bound to the Google Sheet (Extensions > Apps Script
  // was opened FROM the sheet), so getActiveSpreadsheet() always
  // resolves to that sheet — no need to hardcode an ID or paste a URL.
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  ensureSheet(ss, SHEET_USERS, [
    "RegisterNumber", "Name", "Department", "RegisteredAt",
    "Score", "ContestStartTime", "SubmittedAt", "Status"
  ]);
  ensureSheet(ss, SHEET_QUESTIONS, [
    "ID", "Title", "Description", "ProblemStatement", "InputFormat",
    "Constraints", "OutputFormat", "SampleInput", "SampleOutput",
    "Languages", "BuggyCodeJava", "BuggyCodePython",
    "Points", "Active", "CreatedAt"
  ]);
  ensureSheet(ss, SHEET_SUBMISSIONS, [
    "ID", "RegisterNumber", "QuestionID", "Language", "Code",
    "Output", "Correct", "PointsEarned", "Timestamp"
  ]);

  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("ADMIN_PASSWORD")) {
    props.setProperty("ADMIN_PASSWORD", "admin987");
  }
  if (!props.getProperty("CONTEST_DURATION_MINUTES")) {
    props.setProperty("CONTEST_DURATION_MINUTES", String(DEFAULT_CONTEST_MINUTES));
  }

  Logger.log("Setup complete. Remember to set your own ADMIN_PASSWORD in Script Properties.");
}

function ensureSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
}

function getSheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error("Sheet not found: " + name + ". Run the setup() function once from the Apps Script editor.");
  return sheet;
}

/* =========================================================
   HELPERS
   ========================================================= */
function sheetToObjects(sheet) {
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0];
  return values.slice(1).map((row, idx) => {
    const obj = { _row: idx + 2 }; // actual sheet row number
    headers.forEach((h, i) => { obj[h] = row[i]; });
    return obj;
  });
}

function checkAdmin(password) {
  const real = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD");
  if (!password || password !== real) {
    throw new Error("Invalid admin password");
  }
}

function newId() {
  return Utilities.getUuid().split("-")[0];
}

// Resolves a column name to its 1-based index. If the sheet's header row
// doesn't have that column (e.g. it was created before a schema change),
// self-heal by appending it instead of computing an invalid getRange()
// column (indexOf returning -1 -> col 0 -> "starting column ... too
// small" errors). `headers` is updated in place so later lookups in the
// same call see the newly added column too.
function getColumnIndex(sheet, headers, name) {
  let idx = headers.indexOf(name);
  if (idx === -1) {
    const newCol = sheet.getLastColumn() + 1;
    sheet.getRange(1, newCol).setValue(name);
    headers.push(name);
    idx = headers.length - 1;
  }
  return idx + 1;
}

function normalizeOutput(str) {
  // Line-by-line trim + drop trailing blank lines. Case-sensitive on
  // purpose — program output like "Hello World" vs "hello world" is
  // usually a real bug, not a formatting quirk.
  return String(str || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map(l => l.replace(/[ \t]+$/,""))
    .join("\n")
    .replace(/\n+$/,"")
    .trim();
}

/* =========================================================
   SERVER-SIDE EXECUTION VERIFICATION (paiza.io)
   ---------------------------------------------------------
   The client also asks the backend to run code (via the "runCode"
   action below) so participants get instant feedback, but a client
   can lie about the result it got. Final scoring never trusts that —
   at submitContest() time, the backend independently re-executes
   every answer itself and grades on that.

   NOTE: this used to call the public Piston API (emkc.org), but that
   API is no longer freely available — it now requires a manually
   issued authorization token and returns 401 for anonymous requests.
   paiza.io's keyless "guest" API is used instead; it needs no signup,
   but the guest tier is rate-limited, so very high concurrent load
   (e.g. many participants running code at the exact same second)
   could occasionally queue up.
   ========================================================= */
const PAIZA_BASE = "https://api.paiza.io";
const PAIZA_LANGUAGE = { java: "java", python: "python3" };

function paizaRun(language, code, stdin) {
  const lang = PAIZA_LANGUAGE[language];
  if (!lang || !code) return { output: "", errored: true };
  try {
    const createRes = UrlFetchApp.fetch(PAIZA_BASE + "/runners/create", {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify({
        source_code: code,
        language: lang,
        input: stdin || "",
        api_key: "guest"
      }),
      muteHttpExceptions: true
    });
    const created = JSON.parse(createRes.getContentText());
    if (!created || !created.id) return { output: "", errored: true };
    const id = created.id;

    // paiza.io is async: create -> poll get_status until "completed" -> get_details.
    let status = "running";
    for (let i = 0; i < 10 && status !== "completed"; i++) {
      Utilities.sleep(1000);
      const statusRes = UrlFetchApp.fetch(
        PAIZA_BASE + "/runners/get_status?id=" + encodeURIComponent(id) + "&api_key=guest",
        { muteHttpExceptions: true }
      );
      const statusData = JSON.parse(statusRes.getContentText());
      status = statusData.status;
    }
    if (status !== "completed") return { output: "", errored: true };

    const detailsRes = UrlFetchApp.fetch(
      PAIZA_BASE + "/runners/get_details?id=" + encodeURIComponent(id) + "&api_key=guest",
      { muteHttpExceptions: true }
    );
    const details = JSON.parse(detailsRes.getContentText());
    const compileFailed = details.build_result && details.build_result !== "success";
    const ranOk = details.result === "success";
    if (compileFailed || !ranOk) {
      return { output: "", errored: true };
    }
    return { output: details.stdout != null ? details.stdout : "", errored: false };
  } catch (err) {
    return { output: "", errored: true };
  }
}

// Backs the participant-facing "Run" button on the questions page. Runs
// the code once against the question's sample input and reports whether
// it ran cleanly — this is a convenience preview only; final scoring is
// always re-verified independently in submitContest().
function runCodeAction(data) {
  const language = String(data.language || "").toLowerCase();
  const code = String(data.code || "");
  const stdin = String(data.stdin || "");
  const verified = paizaRun(language, code, stdin);
  return { success: true, errored: verified.errored, output: verified.output || "" };
}

/* =========================================================
   CONTEST CONFIG
   ========================================================= */
function getContestConfig() {
  const props = PropertiesService.getScriptProperties();
  const minutes = Number(props.getProperty("CONTEST_DURATION_MINUTES") || DEFAULT_CONTEST_MINUTES);
  return { success: true, durationMinutes: minutes };
}

function adminGetSettings(data) {
  checkAdmin(data.password);
  return getContestConfig();
}

function adminSaveSettings(data) {
  checkAdmin(data.password);
  const minutes = Number(data.durationMinutes);
  if (!minutes || minutes <= 0) throw new Error("Duration must be a positive number of minutes");
  PropertiesService.getScriptProperties().setProperty("CONTEST_DURATION_MINUTES", String(minutes));
  return { success: true, durationMinutes: minutes };
}

/* =========================================================
   PARTICIPANT: REGISTRATION & CONTEST TIMER
   ========================================================= */
function registerUser(data) {
  const regNo = String(data.registerNumber || "").trim();
  const name = String(data.name || "").trim();
  const department = String(data.department || "").trim();
  if (!regNo || !name || !department) throw new Error("Name, Register Number, and Department are required");

  const sheet = getSheet(SHEET_USERS);
  const users = sheetToObjects(sheet);
  const existing = users.find(u => String(u.RegisterNumber) === regNo);
  if (existing) {
    return { success: true, user: toPublicUser(existing) };
  }
  sheet.appendRow([regNo, name, department, new Date().toISOString(), 0, "", "", "in_progress"]);
  return {
    success: true,
    user: { registerNumber: regNo, name, department, score: 0, contestStartTime: "", status: "in_progress" }
  };
}

function toPublicUser(u) {
  return {
    registerNumber: u.RegisterNumber,
    name: u.Name,
    department: u.Department,
    score: Number(u.Score || 0),
    contestStartTime: u.ContestStartTime || "",
    status: u.Status || "in_progress"
  };
}

function findUserRow(sheet, regNo) {
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(regNo)) return i + 1; // 1-indexed sheet row
  }
  return -1;
}

function startContest(data) {
  const regNo = String(data.registerNumber || "").trim();
  if (!regNo) throw new Error("Missing register number");

  const sheet = getSheet(SHEET_USERS);
  const row = findUserRow(sheet, regNo);
  if (row === -1) throw new Error("No participant found for that register number — register first.");

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const startCol = getColumnIndex(sheet, headers, "ContestStartTime");
  const existing = sheet.getRange(row, startCol).getValue();

  let startTime = existing;
  if (!startTime) {
    startTime = new Date().toISOString();
    sheet.getRange(row, startCol).setValue(startTime);
  }

  const config = getContestConfig();
  return { success: true, contestStartTime: startTime, durationMinutes: config.durationMinutes };
}

/* =========================================================
   PARTICIPANT: QUESTIONS
   ========================================================= */
function getQuestions() {
  const questions = sheetToObjects(getSheet(SHEET_QUESTIONS))
    .filter(q => q.Active === true || q.Active === "TRUE" || q.Active === 1)
    .map(publicQuestion);
  return { success: true, questions };
}

function publicQuestion(q) {
  const languages = String(q.Languages || "").split(",").map(l => l.trim()).filter(Boolean);
  return {
    id: q.ID,
    title: q.Title,
    description: q.Description,
    problemStatement: q.ProblemStatement,
    inputFormat: q.InputFormat,
    constraints: q.Constraints,
    outputFormat: q.OutputFormat,
    sampleInput: q.SampleInput,
    sampleOutput: q.SampleOutput,
    languages: languages.length ? languages : ["Java", "Python"],
    starterCode: {
      java: q.BuggyCodeJava || "",
      python: q.BuggyCodePython || ""
    },
    points: Number(q.Points || 0)
    // SampleOutput doubles as the grading target and is intentionally
    // shown to the participant — there is no hidden expected-answer field.
  };
}

/* =========================================================
   PARTICIPANT: FINAL SUBMISSION
   ========================================================= */
function submitContest(data) {
  const regNo = String(data.registerNumber || "").trim();
  if (!regNo) throw new Error("Missing register number");

  const userSheet = getSheet(SHEET_USERS);
  const row = findUserRow(userSheet, regNo);
  if (row === -1) throw new Error("No participant found for that register number");

  const headers = userSheet.getRange(1, 1, 1, userSheet.getLastColumn()).getValues()[0];
  const statusCol = getColumnIndex(userSheet, headers, "Status");
  const alreadySubmitted = String(userSheet.getRange(row, statusCol).getValue()) === "submitted";

  const answers = Array.isArray(data.answers) ? data.answers : [];
  const questions = sheetToObjects(getSheet(SHEET_QUESTIONS));
  const subSheet = getSheet(SHEET_SUBMISSIONS);

  let totalScore = 0;
  let correctCount = 0;
  const now = new Date().toISOString();

  if (!alreadySubmitted) {
    answers.forEach(a => {
      const q = questions.find(q => String(q.ID) === String(a.questionId));
      if (!q) return;
      const language = String(a.language || "").toLowerCase();
      const code = String(a.code || "");

      // Independently re-run the submitted code — never trust the
      // client-reported output/correct flag for scoring.
      const verified = paizaRun(language, code, q.SampleInput);
      const expected = normalizeOutput(q.SampleOutput);
      const actual = normalizeOutput(verified.output);
      const correct = !verified.errored && !!verified.output && expected === actual;
      const points = correct ? Number(q.Points || 0) : 0;
      if (correct) { totalScore += points; correctCount++; }

      subSheet.appendRow([
        newId(), regNo, a.questionId, language, code,
        verified.output || "", correct, points, now
      ]);
    });

    const scoreCol = getColumnIndex(userSheet, headers, "Score");
    const submittedCol = getColumnIndex(userSheet, headers, "SubmittedAt");
    userSheet.getRange(row, scoreCol).setValue(totalScore);
    userSheet.getRange(row, submittedCol).setValue(now);
    userSheet.getRange(row, statusCol).setValue("submitted");
  } else {
    // Already submitted earlier (e.g. double-click, or timer auto-submit
    // racing a manual submit) — just report what's already on record.
    const scoreCol = getColumnIndex(userSheet, headers, "Score");
    totalScore = Number(userSheet.getRange(row, scoreCol).getValue() || 0);
    const subs = sheetToObjects(subSheet).filter(s => String(s.RegisterNumber) === regNo);
    correctCount = subs.filter(s => s.Correct === true || s.Correct === "TRUE").length;
  }

  return {
    success: true,
    score: totalScore,
    correctCount,
    totalQuestions: questions.length,
    submittedAt: now,
    alreadySubmitted
  };
}

/* =========================================================
   ADMIN
   ========================================================= */
function adminLogin(data) {
  checkAdmin(data.password);
  return { success: true };
}

function adminGetQuestions(data) {
  checkAdmin(data.password);
  const questions = sheetToObjects(getSheet(SHEET_QUESTIONS)).map(q => ({
    id: q.ID,
    title: q.Title,
    description: q.Description,
    problemStatement: q.ProblemStatement,
    inputFormat: q.InputFormat,
    constraints: q.Constraints,
    outputFormat: q.OutputFormat,
    sampleInput: q.SampleInput,
    sampleOutput: q.SampleOutput,
    languages: String(q.Languages || "").split(",").map(l => l.trim()).filter(Boolean),
    buggyCodeJava: q.BuggyCodeJava,
    buggyCodePython: q.BuggyCodePython,
    points: q.Points,
    active: q.Active === true || q.Active === "TRUE" || q.Active === 1,
    createdAt: q.CreatedAt
  }));
  return { success: true, questions };
}

function adminCreateQuestion(data) {
  checkAdmin(data.password);
  const sheet = getSheet(SHEET_QUESTIONS);
  const id = newId();
  sheet.appendRow([
    id, data.title, data.description, data.problemStatement, data.inputFormat,
    data.constraints, data.outputFormat, data.sampleInput, data.sampleOutput,
    (data.languages || []).join(","), data.buggyCodeJava || "", data.buggyCodePython || "",
    Number(data.points || 10), true, new Date().toISOString()
  ]);
  return { success: true, id };
}

function adminUpdateQuestion(data) {
  checkAdmin(data.password);
  const sheet = getSheet(SHEET_QUESTIONS);
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(data.id)) {
      const row = i + 1;
      sheet.getRange(row, 2).setValue(data.title);
      sheet.getRange(row, 3).setValue(data.description);
      sheet.getRange(row, 4).setValue(data.problemStatement);
      sheet.getRange(row, 5).setValue(data.inputFormat);
      sheet.getRange(row, 6).setValue(data.constraints);
      sheet.getRange(row, 7).setValue(data.outputFormat);
      sheet.getRange(row, 8).setValue(data.sampleInput);
      sheet.getRange(row, 9).setValue(data.sampleOutput);
      sheet.getRange(row, 10).setValue((data.languages || []).join(","));
      sheet.getRange(row, 11).setValue(data.buggyCodeJava || "");
      sheet.getRange(row, 12).setValue(data.buggyCodePython || "");
      sheet.getRange(row, 13).setValue(Number(data.points || 10));
      return { success: true };
    }
  }
  throw new Error("Question not found");
}

function adminDeleteQuestion(data) {
  checkAdmin(data.password);
  const sheet = getSheet(SHEET_QUESTIONS);
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(data.id)) {
      sheet.deleteRow(i + 1);
      return { success: true };
    }
  }
  throw new Error("Question not found");
}

function adminGetUsers(data) {
  checkAdmin(data.password);
  const users = sheetToObjects(getSheet(SHEET_USERS))
    .map(u => ({
      registerNumber: u.RegisterNumber, name: u.Name, department: u.Department,
      registeredAt: u.RegisteredAt, score: Number(u.Score || 0),
      contestStartTime: u.ContestStartTime, submittedAt: u.SubmittedAt, status: u.Status
    }))
    .sort((a, b) => b.score - a.score);
  return { success: true, users };
}

function adminGetSubmissions(data) {
  checkAdmin(data.password);
  const submissions = sheetToObjects(getSheet(SHEET_SUBMISSIONS)).map(s => ({
    id: s.ID, registerNumber: s.RegisterNumber, questionId: s.QuestionID, language: s.Language,
    code: s.Code, output: s.Output,
    correct: s.Correct === true || s.Correct === "TRUE",
    pointsEarned: s.PointsEarned, timestamp: s.Timestamp
  }));
  return { success: true, submissions };
}
