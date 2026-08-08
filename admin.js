function escapeHtml(s){ return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

let QUESTIONS_CACHE = [];

/* ---------------- auth ---------------- */
document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pass = document.getElementById("adminPass").value;
  const btn = document.getElementById("loginBtn");
  btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
  try {
    await Api.call("adminLogin", { password: pass });
    AdminSession.save(pass);
    enterDashboard();
  } catch(err){
    toast(err.message, "err");
    btn.disabled = false; btn.textContent = "Unlock dashboard";
  }
});

document.getElementById("logoutLink").addEventListener("click", (e) => {
  e.preventDefault();
  AdminSession.clear();
  window.location.reload();
});

function enterDashboard(){
  document.getElementById("loginView").style.display = "none";
  document.getElementById("dashView").style.display = "block";
  document.getElementById("logoutLink").style.display = "inline";
  document.getElementById("statusLeft").textContent = "authenticated";
  switchTab("questions");
  loadQuestions();
}

if(AdminSession.get()){ enterDashboard(); }

/* ---------------- tabs ---------------- */
document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});
function switchTab(name){
  document.querySelectorAll(".tab-btn").forEach(b => {
    const active = b.dataset.tab === name;
    b.style.color = active ? "var(--text)" : "var(--text-dim)";
    b.style.borderBottom = active ? "2px solid var(--amber)" : "2px solid transparent";
    b.style.borderRadius = "0";
  });
  ["questions","settings","leaderboard","submissions"].forEach(n => {
    document.getElementById("tab-" + n).style.display = n === name ? "block" : "none";
  });
  if(name === "settings") loadSettings();
  if(name === "leaderboard") loadLeaderboard();
  if(name === "submissions") loadSubmissions();
}

/* ---------------- contest timer settings ---------------- */
async function loadSettings(){
  try {
    const data = await Api.call("adminGetSettings", { password: AdminSession.get() });
    document.getElementById("contestDuration").value = data.durationMinutes;
  } catch(err){ toast(err.message, "err"); }
}
document.getElementById("settingsForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("saveSettingsBtn");
  btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
  try {
    await Api.call("adminSaveSettings", {
      password: AdminSession.get(),
      durationMinutes: Number(document.getElementById("contestDuration").value)
    });
    toast("Contest duration saved", "ok");
  } catch(err){
    toast(err.message, "err");
  } finally {
    btn.disabled = false; btn.textContent = "Save duration";
  }
});

/* ---------------- questions CRUD ---------------- */
document.getElementById("newQuestionBtn").addEventListener("click", () => openForm());
document.getElementById("cancelFormBtn").addEventListener("click", () => closeForm());

function updateLanguageFieldVisibility(){
  document.getElementById("javaCodeField").style.display = document.getElementById("qLangJava").checked ? "block" : "none";
  document.getElementById("pythonCodeField").style.display = document.getElementById("qLangPython").checked ? "block" : "none";
}
document.getElementById("qLangJava").addEventListener("change", updateLanguageFieldVisibility);
document.getElementById("qLangPython").addEventListener("change", updateLanguageFieldVisibility);

function openForm(q){
  document.getElementById("questionForm").style.display = "block";
  document.getElementById("formTitle").textContent = q ? "Edit question" : "New question";
  document.getElementById("qId").value = q ? q.id : "";
  document.getElementById("qTitle").value = q ? q.title : "";
  document.getElementById("qDescription").value = q ? q.description : "";
  document.getElementById("qProblemStatement").value = q ? q.problemStatement : "";
  document.getElementById("qInputFormat").value = q ? q.inputFormat : "";
  document.getElementById("qOutputFormat").value = q ? q.outputFormat : "";
  document.getElementById("qConstraints").value = q ? q.constraints : "";
  document.getElementById("qSampleInput").value = q ? q.sampleInput : "";
  document.getElementById("qSampleOutput").value = q ? q.sampleOutput : "";
  const langs = q ? (q.languages || []) : ["Python"];
  document.getElementById("qLangJava").checked = langs.includes("Java");
  document.getElementById("qLangPython").checked = langs.includes("Python");
  document.getElementById("qBuggyCodeJava").value = q ? (q.buggyCodeJava || "") : "";
  document.getElementById("qBuggyCodePython").value = q ? (q.buggyCodePython || "") : "";
  document.getElementById("qPoints").value = q ? q.points : 10;
  updateLanguageFieldVisibility();
  document.getElementById("questionForm").scrollIntoView({ behavior: "smooth", block: "center" });
}
function closeForm(){
  document.getElementById("questionForm").style.display = "none";
  document.getElementById("qForm").reset();
  updateLanguageFieldVisibility();
}

document.getElementById("qForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("saveQBtn");
  const id = document.getElementById("qId").value;
  const languages = [];
  if(document.getElementById("qLangJava").checked) languages.push("Java");
  if(document.getElementById("qLangPython").checked) languages.push("Python");
  if(!languages.length){ toast("Select at least one supported language", "err"); return; }

  const payload = {
    password: AdminSession.get(),
    id: id || undefined,
    title: document.getElementById("qTitle").value.trim(),
    description: document.getElementById("qDescription").value.trim(),
    problemStatement: document.getElementById("qProblemStatement").value,
    inputFormat: document.getElementById("qInputFormat").value,
    outputFormat: document.getElementById("qOutputFormat").value,
    constraints: document.getElementById("qConstraints").value,
    sampleInput: document.getElementById("qSampleInput").value,
    sampleOutput: document.getElementById("qSampleOutput").value,
    languages,
    buggyCodeJava: document.getElementById("qBuggyCodeJava").value,
    buggyCodePython: document.getElementById("qBuggyCodePython").value,
    points: Number(document.getElementById("qPoints").value)
  };
  btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
  try {
    await Api.call(id ? "adminUpdateQuestion" : "adminCreateQuestion", payload);
    toast(id ? "Question updated" : "Question created", "ok");
    closeForm();
    loadQuestions();
  } catch(err){
    toast(err.message, "err");
  } finally {
    btn.disabled = false; btn.textContent = "Save question";
  }
});

async function loadQuestions(){
  const box = document.getElementById("questionsTable");
  box.innerHTML = '<div class="empty"><span class="spinner"></span> loading…</div>';
  try {
    const data = await Api.call("adminGetQuestions", { password: AdminSession.get() });
    QUESTIONS_CACHE = data.questions || [];
    if(!QUESTIONS_CACHE.length){ box.innerHTML = '<div class="empty">No questions yet. Create your first one above.</div>'; return; }
    box.innerHTML = '<table><thead><tr><th>Title</th><th>Languages</th><th>Pts</th><th>Active</th><th></th></tr></thead><tbody>' +
      QUESTIONS_CACHE.map(q => `
        <tr>
          <td>${escapeHtml(q.title)}</td>
          <td class="muted">${(q.languages || []).map(escapeHtml).join(", ")}</td>
          <td>${q.points}</td>
          <td>${q.active ? '✓' : '—'}</td>
          <td style="text-align:right; white-space:nowrap;">
            <button class="btn btn-sm btn-ghost edit-btn" data-id="${q.id}">Edit</button>
            <button class="btn btn-sm btn-danger del-btn" data-id="${q.id}">Delete</button>
          </td>
        </tr>`).join("") + '</tbody></table>';

    box.querySelectorAll(".edit-btn").forEach(b => b.addEventListener("click", () => {
      const q = QUESTIONS_CACHE.find(x => String(x.id) === b.dataset.id);
      openForm(q);
    }));
    box.querySelectorAll(".del-btn").forEach(b => b.addEventListener("click", async () => {
      if(!confirm("Delete this question? This can't be undone.")) return;
      try {
        await Api.call("adminDeleteQuestion", { password: AdminSession.get(), id: b.dataset.id });
        toast("Question deleted", "ok");
        loadQuestions();
      } catch(err){ toast(err.message, "err"); }
    }));
  } catch(err){
    box.innerHTML = '<div class="empty">' + escapeHtml(err.message) + '</div>';
  }
}

/* ---------------- leaderboard (internal — organizers only) ---------------- */
async function loadLeaderboard(){
  const box = document.getElementById("leaderboardTable");
  box.innerHTML = '<div class="empty"><span class="spinner"></span> loading…</div>';
  try {
    const data = await Api.call("adminGetUsers", { password: AdminSession.get() });
    const users = data.users || [];
    if(!users.length){ box.innerHTML = '<div class="empty">No participants registered yet.</div>'; return; }
    box.innerHTML = '<table><thead><tr><th>#</th><th>Name</th><th>Register No.</th><th>Department</th><th>Status</th><th style="text-align:right;">Score</th></tr></thead><tbody>' +
      users.map((u,i) => `<tr>
          <td class="${i<3 ? 'rank-'+(i+1) : ''}">${i+1}</td>
          <td>${escapeHtml(u.name)}</td>
          <td class="muted">${escapeHtml(u.registerNumber)}</td>
          <td class="muted">${escapeHtml(u.department || "")}</td>
          <td>${u.status === 'submitted' ? '<span class="badge badge-easy">submitted</span>' : '<span class="badge badge-medium">in progress</span>'}</td>
          <td style="text-align:right;">${u.score}</td>
        </tr>`).join("") +
      '</tbody></table>';
  } catch(err){
    box.innerHTML = '<div class="empty">' + escapeHtml(err.message) + '</div>';
  }
}

/* ---------------- submissions ---------------- */
async function loadSubmissions(){
  const box = document.getElementById("submissionsTable");
  box.innerHTML = '<div class="empty"><span class="spinner"></span> loading…</div>';
  try {
    const data = await Api.call("adminGetSubmissions", { password: AdminSession.get() });
    const subs = (data.submissions || []).slice().reverse();
    if(!subs.length){ box.innerHTML = '<div class="empty">No submissions logged yet.</div>'; return; }
    box.innerHTML = '<table><thead><tr><th>When</th><th>Register No.</th><th>Question</th><th>Lang</th><th>Result</th><th style="text-align:right;">Pts</th></tr></thead><tbody>' +
      subs.slice(0, 200).map(s => `
        <tr>
          <td class="muted">${escapeHtml(s.timestamp || "")}</td>
          <td>${escapeHtml(s.registerNumber)}</td>
          <td class="muted">#${escapeHtml(String(s.questionId))}</td>
          <td class="muted">${escapeHtml(s.language || "")}</td>
          <td>${s.correct ? '<span class="badge badge-easy">correct</span>' : '<span class="badge badge-hard">wrong</span>'}</td>
          <td style="text-align:right;">${s.pointsEarned}</td>
        </tr>`).join("") + '</tbody></table>';
  } catch(err){
    box.innerHTML = '<div class="empty">' + escapeHtml(err.message) + '</div>';
  }
}
