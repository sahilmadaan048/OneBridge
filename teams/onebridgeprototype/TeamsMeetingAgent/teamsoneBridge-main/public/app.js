// Onebridge side panel logic: Teams init, state, and API calls.

const state = {
  incognito: false,
  busy: false,
  flags: {}, // server feature flags loaded from /api/config
  transcript: [] // accumulated meeting context lines
};

// Load public feature flags so the UI can adapt (P2-T0).
(async function loadFlags() {
  try {
    const res = await fetch("/api/config");
    if (res.ok) {
      const cfg = await res.json();
      state.flags = (cfg && cfg.flags) || {};
    }
  } catch (_) { /* defaults are fine */ }
})();

// Initialize the Teams SDK if running inside Teams; degrade gracefully if not.
(async function initTeams() {
  try {
    if (window.microsoftTeams) {
      await microsoftTeams.app.initialize();
      // Tell Teams the tab loaded successfully — without this the meeting side panel
      // can stay blank/spinning on some clients.
      try { microsoftTeams.app.notifySuccess(); } catch (_) { /* not all contexts support it */ }
      const context = await microsoftTeams.app.getContext();
      if (context.app && context.app.theme) {
        applyTheme(context.app.theme);
      }
      microsoftTeams.app.registerOnThemeChangeHandler(applyTheme);
    }
  } catch (err) {
    setStatus("Running standalone (Teams SDK not available).");
  }
})();

function applyTheme(theme) {
  document.body.dataset.theme = theme;
}

const els = {
  input: document.getElementById("speechInput"),
  ask: document.getElementById("askInput"),
  select: document.getElementById("actionSelect"),
  status: document.getElementById("status"),
  output: document.getElementById("output"),
  incognito: document.getElementById("incognitoToggle"),
  contextLog: document.getElementById("contextLog"),
  contextCount: document.getElementById("contextCount"),
  controls: [
    document.getElementById("btnRun"),
    document.getElementById("btnAsk"),
    document.getElementById("actionSelect")
  ]
};

els.incognito.addEventListener("change", () => {
  state.incognito = els.incognito.checked;
  document.body.classList.toggle("incognito-on", state.incognito);
  setStatus(state.incognito ? "Incognito on — nothing leaves the tenant boundary." : "");
});

document.getElementById("btnRun").addEventListener("click", () => run(els.select.value));
document.getElementById("btnAsk").addEventListener("click", ask);
els.ask.addEventListener("keydown", (e) => {
  if (e.key === "Enter") ask();
});

// Ask-the-meeting: the bot answers out loud into the meeting for everyone to hear.
const askMeetingEls = {
  btn: document.getElementById("btnAskMeeting"),
  input: document.getElementById("askMeetingInput"),
  status: document.getElementById("askMeetingStatus")
};
if (askMeetingEls.btn) {
  askMeetingEls.btn.addEventListener("click", askMeeting);
  askMeetingEls.input.addEventListener("keydown", (e) => { if (e.key === "Enter") askMeeting(); });
}
async function askMeeting() {
  const text = (askMeetingEls.input.value || "").trim();
  if (!text) return;
  askMeetingEls.status.textContent = "Asking Onebridge to answer out loud in the meeting…";
  askMeetingEls.btn.disabled = true;
  try {
    const res = await fetch("/api/speak-to-meeting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text })
    });
    if (res.ok) {
      askMeetingEls.status.textContent = "Onebridge is answering out loud in the meeting.";
      askMeetingEls.input.value = "";
    } else {
      const body = await res.json().catch(() => ({}));
      askMeetingEls.status.textContent = body.error || `Failed (${res.status}).`;
    }
  } catch (err) {
    askMeetingEls.status.textContent = `Error: ${err.message}`;
  } finally {
    askMeetingEls.btn.disabled = false;
  }
}
document.getElementById("btnClearContext").addEventListener("click", clearContext);

// ---- Meeting context ----------------------------------------------------

function addContext(line) {
  if (!line) return;
  // Two hub connections (observer + translator) can broadcast the same transcript line, and the
  // messages may interleave with other lines, so a last-line-only guard misses non-adjacent dupes.
  // Dedupe against a recent window instead.
  const recent = state.transcript.slice(-12);
  if (recent.includes(line)) return;
  state.transcript.push(line);
  renderContext();
}

function getContext() {
  return state.transcript.join("\n");
}

function clearContext() {
  state.transcript = [];
  renderContext();
  setStatus("Meeting context cleared.");
}

function renderContext() {
  els.contextCount.textContent = state.transcript.length;
  els.contextLog.innerHTML = state.transcript
    .map((l) => `<div class="context-line">${escapeHtml(l)}</div>`)
    .join("");
}

// ---- Status / busy ------------------------------------------------------

function setStatus(msg) {
  els.status.textContent = msg;
}

function setThinking() {
  els.status.innerHTML = '<span class="spinner"></span> Onebridge is thinking…';
}

function setBusy(busy) {
  state.busy = busy;
  els.controls.forEach((b) => (b.disabled = busy));
}

// Scrolls the output into view and briefly flashes it so the answer is obvious.
function revealOutput() {
  els.output.scrollIntoView({ behavior: "smooth", block: "start" });
  els.output.classList.remove("flash");
  void els.output.offsetWidth; // restart the animation
  els.output.classList.add("flash");
}

// ---- API ----------------------------------------------------------------

async function callApi(endpoint, body) {
  const res = await fetch(`/api/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-onebridge-incognito": String(state.incognito)
    },
    body: JSON.stringify({ ...body, context: getContext() })
  });
  if (!res.ok) {
    throw new Error(`API ${endpoint} returned ${res.status}`);
  }
  return res.json();
}

const renderers = {
  translate: renderTranslate,
  suggest: renderSuggest,
  notes: renderNotes,
  email: renderEmail,
  cost: renderCost,
  risk: renderRisk,
  questions: renderQuestions,
  objection: renderObjection
};

async function run(feature) {
  const text = els.input.value.trim();
  // U0: prefer the live meeting transcript; the manual box is only an override.
  const liveContext = getContext();
  const effectiveText = text || liveContext;
  if (!effectiveText) {
    setStatus("No meeting context yet — speak in the meeting or use Advanced manual input.");
    return;
  }
  if (text && feature !== "translate") addContext(`Input: ${text}`);

  setBusy(true);
  setThinking();
  try {
    const body = feature === "translate" ? { text: effectiveText, to: "en" } : { text: effectiveText };
    const data = await callApi(feature, body);
    renderers[feature](data);
    setStatus(data && data.stub ? "Showing demo (stub) response." : "Done.");
    revealOutput();
  } catch (err) {
    setStatus(`Error: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

async function ask() {
  const text = els.ask.value.trim();
  if (!text) {
    setStatus("Type a question first.");
    return;
  }
  setBusy(true);
  setThinking();
  try {
    const data = await callApi("ask", { text });
    renderAsk(data, text);
    setStatus(data && data.stub ? "Showing demo (stub) response." : "Done.");
    els.ask.value = "";
    revealOutput();
  } catch (err) {
    setStatus(`Error: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

// ---- Helpers ------------------------------------------------------------

function badge(data) {
  return data && data.stub ? '<span class="badge">demo</span>' : "";
}

function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

// Minimal markdown: **bold**, "- " bullets, blank-line paragraphs.
function mdToHtml(text) {
  const lines = String(text || "").split("\n");
  let html = "";
  let inList = false;
  for (const raw of lines) {
    let line = escapeHtml(raw).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    if (/^\s*[-•]\s+/.test(raw)) {
      if (!inList) { html += "<ul>"; inList = true; }
      html += `<li>${line.replace(/^\s*[-•]\s+/, "")}</li>`;
    } else {
      if (inList) { html += "</ul>"; inList = false; }
      if (line.trim()) html += `<p>${line}</p>`;
    }
  }
  if (inList) html += "</ul>";
  return html;
}

const copyRegistry = [];
function copyBtn(text) {
  const i = copyRegistry.push(text) - 1;
  return `<button class="copy-btn" data-copy="${i}">Copy</button>`;
}
els.output.addEventListener("click", (e) => {
  const btn = e.target.closest(".copy-btn");
  if (!btn) return;
  const text = copyRegistry[Number(btn.dataset.copy)];
  navigator.clipboard.writeText(text).then(() => {
    btn.textContent = "Copied";
    setTimeout(() => (btn.textContent = "Copy"), 1500);
  });
});

function list(items) {
  return (items || []).map((s) => `<li>${escapeHtml(s)}</li>`).join("");
}

// ---- Renderers ----------------------------------------------------------

function renderTranslate(data) {
  addContext(`Client: ${data.translated}`);
  els.output.innerHTML = `
    <h3>Translation ${badge(data)}</h3>
    <p class="muted">Detected: ${escapeHtml(data.from || "?")}</p>
    <p>${escapeHtml(data.translated)}</p>
  `;
}

function renderSuggest(data) {
  els.output.innerHTML = `
    <h3>Suggested Azure Solution ${badge(data)}</h3>
    <p>${escapeHtml(data.summary || "")}</p>
    <ul>${list(data.services)}</ul>
  `;
}

function renderNotes(data) {
  els.output.innerHTML = `
    <h3>Meeting Notes ${badge(data)}</h3>
    <strong>Summary</strong>
    <ul>${list(data.summary)}</ul>
    <strong>Action Items</strong>
    <ul>${list(data.actions)}</ul>
  `;
}

function renderEmail(data) {
  const full = `Subject: ${data.subject}\n\n${data.body}`;
  els.output.innerHTML = `
    <h3>Follow-up Email ${badge(data)} ${copyBtn(full)}</h3>
    <p><strong>Subject:</strong> ${escapeHtml(data.subject)}</p>
    <div class="prose">${mdToHtml(data.body)}</div>
  `;
}

function renderCost(data) {
  const rows = (data.items || [])
    .map((i) => `<tr><td>${escapeHtml(i.service)}</td><td>${escapeHtml(i.estimate)}</td></tr>`)
    .join("");
  els.output.innerHTML = `
    <h3>Cost Estimate ${badge(data)}</h3>
    <p class="total">${escapeHtml(data.total || "")}</p>
    <table class="cost-table"><tbody>${rows}</tbody></table>
    ${data.assumptions ? `<p class="muted">Assumptions</p><ul>${list(data.assumptions)}</ul>` : ""}
  `;
}

function renderRisk(data) {
  const flags = data.flags || [];
  if (!flags.length) {
    els.output.innerHTML = `<h3>Risk & Compliance ${badge(data)}</h3><p>No risks flagged.</p>`;
    return;
  }
  const items = flags
    .map(
      (f) => `<li><span class="sev sev-${escapeHtml(f.severity || "low")}">${escapeHtml(
        (f.severity || "low").toUpperCase()
      )}</span> <strong>${escapeHtml(f.type)}</strong> — ${escapeHtml(f.detail)}</li>`
    )
    .join("");
  els.output.innerHTML = `<h3>Risk & Compliance ${badge(data)}</h3><ul class="risk-list">${items}</ul>`;
}

function renderQuestions(data) {
  els.output.innerHTML = `
    <h3>Discovery Questions ${badge(data)}</h3>
    <ul>${list(data.questions)}</ul>
  `;
}

function renderObjection(data) {
  els.output.innerHTML = `
    <h3>Objection Response ${badge(data)} ${copyBtn(data.response || "")}</h3>
    <div class="prose">${mdToHtml(data.response)}</div>
    ${data.talkingPoint ? `<p class="muted">Talking point</p><p><em>${escapeHtml(data.talkingPoint)}</em></p>` : ""}
  `;
}

function renderAsk(data, question) {
  addContext(`Q: ${question}`);
  els.output.innerHTML = `
    <h3>Ask Onebridge ${badge(data)} ${copyBtn(data.answer || "")}</h3>
    <p class="muted">${escapeHtml(question)}</p>
    <div class="prose">${mdToHtml(data.answer)}</div>
  `;
}

// §2: Passively transcribe the meeting into the shared context whenever anyone speaks — even
// when no translator session is running. Joins the bot once (idempotent) and opens a listen-only
// hub connection that only consumes `transcript` messages (no speakers, no target language).
(function observeMeeting() {
  let ws = null;

  async function begin() {
    try {
      if (!window.microsoftTeams) return;
      try { await microsoftTeams.app.initialize(); } catch (_) { /* may already be initialized */ }
      const ctx = await microsoftTeams.app.getContext();
      const meetingId = ctx.meeting && ctx.meeting.id;
      if (!meetingId) return; // not in a meeting — nothing to observe
      let joinUrl = await detectJoinUrl();
      if (!joinUrl) {
        // Fall back to a link the translator saved earlier this/last session.
        try { joinUrl = localStorage.getItem("onebridge_joinurl_" + meetingId) || ""; } catch (_) { joinUrl = ""; }
      }
      if (!joinUrl) return; // can't join without a link (RSC may be missing, no saved link yet)
      const res = await fetch("/api/observe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meetingId, userId: ctx.user && ctx.user.id, joinUrl })
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.hubUrl) connect(data.hubUrl, data.token, meetingId, ctx.user && ctx.user.id);
    } catch (_) { /* observation is best-effort */ }
  }

  function detectJoinUrl() {
    return new Promise((resolve) => {
      try {
        const m = microsoftTeams.meeting;
        if (!m || !m.getMeetingDetailsVerbose) return resolve(null);
        m.getMeetingDetailsVerbose((err, details) => {
          const url = details && details.details && details.details.joinUrl;
          resolve(!err && url ? url : null);
        });
      } catch (_) { resolve(null); }
    });
  }

  function connect(url, token, meetingId, userId) {
    try {
      const wsUrl = token ? `${url}?access_token=${encodeURIComponent(token)}` : url;
      ws = new WebSocket(wsUrl);
      ws.onopen = () =>
        ws.send(JSON.stringify({ type: "subscribe", meetingId, userId, speakerIds: [], targetLang: "" }));
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === "transcript" && msg.text) {
          addContext(`${msg.speaker || "Speaker"}: ${msg.text}`);
        } else if (msg.type === "agent" && msg.text) {
          addContext(`Onebridge: ${msg.text}`);
        }
      };
      ws.onclose = () => { ws = null; };
    } catch (_) { /* ignore */ }
  }

  window.addEventListener("beforeunload", () => { try { if (ws) ws.close(); } catch (_) { /* ignore */ } });
  begin();
})();

// Expose a small API for the voice agent (voice.js) to share meeting context and call agents.
window.onebridge = {
  addContext,
  getContext,
  callApi,
  setStatus,
  renderAsk,
  revealOutput,
  get flags() { return state.flags; },
  isIncognito() { return state.incognito; }
};

