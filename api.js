/* =========================================================
   API — thin wrapper around the Apps Script web app.
   Uses text/plain content-type on purpose: it keeps the
   request a "simple request" so the browser skips the CORS
   preflight, which Apps Script web apps can't answer.
   ========================================================= */
const Api = {
  configured() {
    // Any real deployed Apps Script web app URL will look like
    // https://script.google.com/macros/s/XXXX/exec — we just need to
    // make sure the placeholder from the README was actually replaced.
    return !!(CONFIG.API_URL &&
      CONFIG.API_URL.startsWith("https://script.google.com/macros/s/AKfycbx0ieViWa7fclaYhugCfoPIwFp1L5UR9cSuEEgmEVokGNBtPomry-jjhGgO18yX807Q/exec") &&
      CONFIG.API_URL.endsWith("/exec") &&
      !CONFIG.API_URL.includes("PASTE_YOUR_WEB_APP_URL_HERE"));
  },

  async call(action, payload = {}){
    if(!this.configured()){
      throw new Error("Backend not configured yet — set CONFIG.API_URL in config.js");
    }
    let res;
    try {
      res = await fetch(CONFIG.API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain"
        },
        mode: "cors",
        body: JSON.stringify({ action, ...payload })
      });
    } catch (networkErr) {
      // fetch() itself throws "Failed to fetch" / "TypeError: NetworkError"
      // when the request never gets a valid CORS response at all. For an
      // Apps Script web app this almost always means one of:
      //  1) The URL in config.js is stale (redeployed without updating it,
      //     or copied the /dev URL instead of the /exec one).
      //  2) The deployment's "Who has access" isn't set to "Anyone".
      //  3) There's no internet connection right now.
      throw new Error(
        "Couldn't reach the backend (failed to fetch). Check that config.js has the " +
        "correct /exec URL from Deploy → Manage deployments, and that the deployment's " +
        "access is set to \"Anyone\"."
      );
    }
    if(!res.ok){
      throw new Error("Network error (" + res.status + ")");
    }
    const data = await res.json();
    if(data.success === false){
      throw new Error(data.message || "Request failed");
    }
    return data;
  }
};

/* ---------- toast helper (used across pages) ---------- */
function toast(msg, type = ""){
  const el = document.createElement("div");
  el.className = "toast " + type;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/* ---------- participant session (localStorage) ---------- */
const Session = {
  KEY: "debugArenaUser",
  save(user){ localStorage.setItem(this.KEY, JSON.stringify(user)); },
  get(){
    try { return JSON.parse(localStorage.getItem(this.KEY)); }
    catch(e){ return null; }
  },
  clear(){ localStorage.removeItem(this.KEY); },
  requireOrRedirect(){
    const u = this.get();
    if(!u){ window.location.href = "index.html"; return null; }
    return u;
  }
};

/* ---------- admin session (sessionStorage — cleared on tab close) ---------- */
const AdminSession = {
  KEY: "debugArenaAdminPass",
  save(pass){ sessionStorage.setItem(this.KEY, pass); },
  get(){ return sessionStorage.getItem(this.KEY); },
  clear(){ sessionStorage.removeItem(this.KEY); }
};
