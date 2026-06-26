// Onebridge in-panel Translator (merged into the main side panel — P2-T1).
//
// One surface, one WebSocket, one shared meeting context with the agents:
//  - Streams the live roster (speaker pickers) and per-utterance translations addressed to THIS
//    user only, with partial/final updates and barge-in (drops stale audio).
//  - Feeds the live transcript into window.onebridge context so the agents reason over real
//    speech (P2-T3).
//  - Defaults to Overlay (does NOT mute everyone); Private Interpreter mute is explicit (P2-T5).
//
// No-ops gracefully when the translator UI is not present on the page.

(function () {
  if (!document.getElementById("btnStart")) return; // translator UI not on this page

  const state = {
    session: null, // { sessionId, hubUrl, token }
    ws: null,
    context: { meetingId: null, userId: null, tenantId: null, joinUrl: null },
    roster: [],
    selected: new Set(),
    running: false,
    stopping: false, // set on explicit Stop so we don't auto-reconnect
    mutedByUs: false,
    // When true the bot streams neural audio and the panel must NOT also run browser TTS (else two
    // voices speak the same line). Default true (this deployment streams neural audio; the API also
    // defaults the flag to true) and self-heal to true the moment any audio chunk arrives.
    botAudio: true,
    latestSeq: new Map(), // speaker -> latest seq seen (drop stale partials)
    reconnect: { attempts: 0, timer: null } // exponential-backoff reconnect (P3-T1)
  };

  const els = {
    meetingLink: document.getElementById("meetingLink"),
    meetingHint: document.getElementById("meetingHint"),
    sourceLang: document.getElementById("sourceLang"),
    targetLang: document.getElementById("targetLang"),
    roster: document.getElementById("roster"),
    start: document.getElementById("btnStart"),
    stop: document.getElementById("btnStop"),
    status: document.getElementById("xlStatus"),
    feed: document.getElementById("feed"),
    incognito: document.getElementById("incognitoToggle")
  };

  function incognito() {
    return window.onebridge && typeof window.onebridge.isIncognito === "function"
      ? window.onebridge.isIncognito()
      : !!(els.incognito && els.incognito.checked);
  }

  // ---- Feature flags ----------------------------------------------------
  (async function loadFlags() {
    try {
      const res = await fetch("/api/config");
      if (res.ok) {
        const cfg = await res.json();
        // Only let config turn bot audio OFF; never override a true we already learned from a real
        // audio chunk. (Self-heal in onAudio wins.)
        if (cfg && cfg.flags && cfg.flags.botNeuralAudio === false) state.botAudio = false;
      }
    } catch (_) { /* defaults fine */ }
  })();

  // ---- Teams context ----------------------------------------------------
  (async function initTeams() {
    try {
      if (window.microsoftTeams) {
        await microsoftTeams.app.initialize();
        const ctx = await microsoftTeams.app.getContext();
        state.context.meetingId = ctx.meeting && ctx.meeting.id;
        state.context.userId = ctx.user && ctx.user.id;
        state.context.tenantId = ctx.user && ctx.user.tenant && ctx.user.tenant.id;
        loadPrefs(); // restore saved language/speakers/mode for this meeting (P3-T3)
        tryDetectJoinUrl();
      } else {
        loadPrefs();
        els.meetingHint.textContent = "Running standalone — paste the meeting link to begin.";
      }
    } catch (_) {
      els.meetingHint.textContent = "Teams SDK unavailable — paste the meeting link to begin.";
    }
  })();

  // P3-T4: best-effort join-URL detection with actionable guidance when RSC is missing.
  function tryDetectJoinUrl() {
    const m = window.microsoftTeams && microsoftTeams.meeting;
    if (!m || !m.getMeetingDetailsVerbose) {
      els.meetingHint.textContent = "Couldn't auto-detect the meeting — paste the link above.";
      return;
    }
    try {
      m.getMeetingDetailsVerbose((err, details) => {
        const url = details && details.details && details.details.joinUrl;
        if (err) {
          els.meetingHint.textContent =
            "Couldn't read meeting details — re-add Onebridge to this meeting to grant permission, or paste the link above.";
          return;
        }
        if (url) {
          state.context.joinUrl = url;
          if (!els.meetingLink.value) els.meetingLink.value = url;
          els.meetingHint.textContent = "Detected the current meeting.";
        } else {
          els.meetingHint.textContent = "Meeting link not available — paste it above to begin.";
        }
      });
    } catch (_) {
      els.meetingHint.textContent = "Couldn't auto-detect the meeting — paste the link above.";
    }
  }

  // ---- Controls ---------------------------------------------------------
  els.start.addEventListener("click", start);
  els.stop.addEventListener("click", stop);
  els.targetLang.addEventListener("change", () => { savePrefs(); if (state.running) sendPrefs(); });
  els.sourceLang.addEventListener("change", () => { savePrefs(); if (state.running) sendPrefs(); });
  document.querySelectorAll('input[name="mode"]').forEach((r) =>
    r.addEventListener("change", () => {
      savePrefs();
      if (!state.running) return;
      applyMuteForMode();
      sendPrefs();
    })
  );
  if (els.incognito) {
    els.incognito.addEventListener("change", () => {
      if (state.running && state.ws && state.ws.readyState === WebSocket.OPEN) sendPrefs();
    });
  }

  function setStatus(msg) { els.status.textContent = msg; }

  function mode() {
    const checked = document.querySelector('input[name="mode"]:checked');
    return checked ? checked.value : "overlay";
  }

  // ---- Session lifecycle ------------------------------------------------
  async function start() {
    const joinUrl = els.meetingLink.value.trim() || state.context.joinUrl || "";
    if (!joinUrl) { setStatus("Paste the meeting link first."); return; }
    // Remember the link so the panel can keep transcribing into context on later loads (§2).
    try { if (state.context.meetingId) localStorage.setItem("onebridge_joinurl_" + state.context.meetingId, joinUrl); } catch (_) { /* ignore */ }
    // Create/resume WebAudio inside the click gesture so browser autoplay policy lets translated
    // audio play (otherwise the AudioContext stays suspended and you hear nothing).
    ensureAudio();
    // Mute (if Private) inside the click gesture — Teams blocks toggleIncomingClientAudio from
    // async callbacks.
    if (mode() === "private") muteIncoming();
    state.stopping = false;
    state.reconnect.attempts = 0;
    clearReconnect();
    els.start.disabled = true;
    setStatus("Starting translator…");
    try {
      const res = await fetch("/api/translate/session", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-onebridge-incognito": String(incognito()) },
        body: JSON.stringify({
          meetingId: state.context.meetingId,
          userId: state.context.userId,
          joinUrl,
          targetLang: els.targetLang.value,
          speakerIds: [...state.selected],
          mode: mode(),
          incognito: incognito()
        })
      });
      if (!res.ok) throw new Error(`session ${res.status}`);
      state.session = await res.json();
      connectHub();
    } catch (err) {
      setOffline(`Could not reach the bot (${err.message}).`);
    }
  }

  function connectHub() {
    const url = state.session && state.session.hubUrl;
    if (!url) { setOffline("No realtime channel was returned by the bot."); return; }
    try {
      const wsUrl = state.session.token ? `${url}?access_token=${encodeURIComponent(state.session.token)}` : url;
      const ws = new WebSocket(wsUrl);
      state.ws = ws;
      ws.onopen = () => {
        state.reconnect.attempts = 0;
        markRunning(true);
        setStatus(state.roster.length ? "Reconnected." : "Connected. Loading participants…");
        sendSubscribe();
        if (state.roster.length) renderRoster(); // resync the picker immediately on reconnect
      };
      ws.onmessage = (ev) => handleHubMessage(ev.data);
      ws.onerror = () => setStatus("Realtime channel error.");
      ws.onclose = () => {
        state.ws = null;
        if (state.stopping) { markRunning(false); return; }
        scheduleReconnect(); // P3-T1: auto-reconnect with backoff + resync
      };
    } catch (err) {
      setOffline(`Hub connect failed (${err.message}).`);
    }
  }

  // P3-T1: reconnect with exponential backoff while a session is active.
  function scheduleReconnect() {
    if (state.stopping) return;
    const attempt = ++state.reconnect.attempts;
    const delay = Math.min(15000, 1000 * Math.pow(2, attempt - 1)); // 1s,2s,4s… cap 15s
    setStatus(`Disconnected — reconnecting (attempt ${attempt})…`);
    clearReconnect();
    state.reconnect.timer = setTimeout(() => { if (!state.stopping) connectHub(); }, delay);
  }

  function clearReconnect() {
    if (state.reconnect.timer) { clearTimeout(state.reconnect.timer); state.reconnect.timer = null; }
  }

  function sendSubscribe() {
    send({
      type: "subscribe",
      sessionId: state.session && state.session.sessionId,
      meetingId: state.context.meetingId,
      userId: state.context.userId,
      sourceLang: els.sourceLang.value,
      targetLang: els.targetLang.value,
      speakerIds: [...state.selected],
      mode: mode(),
      incognito: incognito()
    });
  }

  function sendPrefs() {
    send({
      type: "updatePrefs",
      sessionId: state.session && state.session.sessionId,
      sourceLang: els.sourceLang.value,
      targetLang: els.targetLang.value,
      speakerIds: [...state.selected],
      mode: mode(),
      incognito: incognito()
    });
  }

  function send(obj) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(obj));
  }

  function handleHubMessage(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.type) {
      case "roster":
        state.roster = msg.participants || [];
        renderRoster();
        setStatus("Pick who to translate.");
        break;
      case "translated": onTranslated(msg); break;
      case "audio": onAudio(msg); break;
      case "transcript": onTranscript(msg); break;
      case "status": if (msg.text) setStatus(msg.text); break;
      case "error": setStatus(`Bot: ${msg.text || "error"}`); break;
    }
  }

  // ---- Live translation + transcript ------------------------------------
  function onTranslated(msg) {
    const speaker = msg.speaker || "Speaker";
    const seq = typeof msg.seq === "number" ? msg.seq : null;
    if (seq != null) {
      const latest = state.latestSeq.get(speaker) || 0;
      if (seq < latest) return; // stale partial
      state.latestSeq.set(speaker, seq);
    }
    upsertFeedLine(speaker, seq, msg.translated, msg.isFinal !== false, "xl-translated");
    // The bot streams neural audio for finals (see onAudio). We do NOT also run browser TTS here:
    // speechSynthesis plays off the WebAudio timeline and would overlap the bot audio ("two voices").
    if (msg.audioBase64) { state.botAudio = true; scheduleBuffer(base64ToPcmBuffer(msg.audioBase64)); }
  }

  // Audio plays in a strict FIFO queue (scheduled on the WebAudio timeline) so chunks within an
  // utterance are gapless and successive utterances never overlap into "multiple voices".
  function onAudio(msg) {
    if (msg.audioBase64) {
      // The bot is delivering neural audio: never also run browser TTS for the same line.
      state.botAudio = true;
      scheduleBuffer(base64ToPcmBuffer(msg.audioBase64));
    }
  }

  // P2-T3: feed the live transcript (English) into the shared agent context only.
  function onTranscript(msg) {
    if (!msg.text) return; // omitted in incognito
    const speaker = msg.speaker || "Speaker";
    // Context only — do NOT render the transcript in the feed. The feed shows only translated
    // lines for the speakers you selected.
    if (window.onebridge && typeof window.onebridge.addContext === "function") {
      window.onebridge.addContext(`${speaker}: ${msg.text}`);
    }
  }

  async function stop() {
    setStatus("Stopping…");
    state.stopping = true;
    clearReconnect();
    send({ type: "unsubscribe", sessionId: state.session && state.session.sessionId });
    if (state.ws) { try { state.ws.close(); } catch (_) { /* ignore */ } state.ws = null; }
    await unmuteIfNeeded();
    if (state.session && state.session.sessionId) {
      try {
        await fetch("/api/translate/session", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: state.session.sessionId, joinUrl: els.meetingLink.value.trim() })
        });
      } catch (_) { /* best effort */ }
    }
    state.session = null;
    markRunning(false);
    setStatus("Stopped.");
  }

  function markRunning(running) {
    state.running = running;
    els.start.disabled = running;
    els.stop.disabled = !running;
    if (running) applyMuteForMode();
  }

  // ---- Roster + selection ----------------------------------------------
  function renderRoster() {
    if (!state.roster.length) {
      els.roster.innerHTML = '<p class="muted">No participants reported yet.</p>';
      return;
    }
    els.roster.innerHTML = state.roster
      .map((p) => `
        <label class="roster-row">
          <input type="checkbox" data-id="${escapeAttr(p.id)}" ${state.selected.has(p.id) ? "checked" : ""} />
          <span>${escapeHtml(p.name || p.id)}</span>
        </label>`)
      .join("");
    els.roster.querySelectorAll('input[type="checkbox"]').forEach((cb) =>
      cb.addEventListener("change", () => {
        const id = cb.dataset.id;
        if (cb.checked) state.selected.add(id); else state.selected.delete(id);
        savePrefs();
        if (state.running) sendPrefs();
      })
    );
  }

  // ---- Private Interpreter muting (explicit; default is Overlay) --------
  function applyMuteForMode() {
    if (mode() === "private") muteIncoming();
    else unmuteIfNeeded();
  }

  function muteIncoming() {
    const m = window.microsoftTeams && microsoftTeams.meeting;
    if (!m || !m.toggleIncomingClientAudio) {
      setStatus("Private mode needs a Teams meeting (new client). Using Overlay.");
      return;
    }
    const doToggle = () =>
      m.toggleIncomingClientAudio((err) => {
        if (err) setStatus("Couldn't mute meeting audio — re-add the app to grant permission.");
        else { state.mutedByUs = true; setStatus("Private mode ON: you'll hear only the translation."); }
      });
    try {
      m.getIncomingClientAudioState((err, muted) => {
        if (err) { doToggle(); return; }
        if (muted) { state.mutedByUs = false; setStatus("Meeting audio already muted."); }
        else doToggle();
      });
    } catch (_) { doToggle(); }
  }

  function unmuteIfNeeded() {
    return new Promise((resolve) => {
      if (!state.mutedByUs || !window.microsoftTeams || !microsoftTeams.meeting) return resolve();
      try {
        microsoftTeams.meeting.toggleIncomingClientAudio(() => { state.mutedByUs = false; resolve(); });
      } catch (_) { state.mutedByUs = false; resolve(); }
    });
  }

  // ---- Private playback (WebAudio + browser TTS fallback) ---------------
  function speakLocally(text, lang) {
    try {
      if (!window.speechSynthesis) return;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = bcp47(lang);
      window.speechSynthesis.speak(u);
    } catch (_) { /* ignore */ }
  }

  let audioCtx = null;
  let nextStartTime = 0; // WebAudio timeline cursor for gapless FIFO playback
  function ensureAudio() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended" && audioCtx.resume) audioCtx.resume();
      nextStartTime = audioCtx.currentTime;
    } catch (_) { /* ignore */ }
  }
  function base64ToPcmBuffer(b64) {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const bytes = atob(b64);
    const len = Math.floor(bytes.length / 2);
    const buf = audioCtx.createBuffer(1, len, 16000);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const lo = bytes.charCodeAt(i * 2);
      const hi = bytes.charCodeAt(i * 2 + 1);
      let val = (hi << 8) | lo;
      if (val >= 0x8000) val -= 0x10000;
      ch[i] = val / 32768;
    }
    return buf;
  }

  // Queue audio on the WebAudio timeline: each buffer starts exactly when the previous one ends, so
  // chunks within an utterance are gapless and successive utterances play one-after-another (never
  // overlapping into multiple voices). A soft backlog cap avoids minutes of lag if speech is dense.
  function scheduleBuffer(buf) {
    try {
      if (!buf || !audioCtx) return;
      const now = audioCtx.currentTime;
      if (nextStartTime < now) nextStartTime = now;          // idle gap -> start now
      if (nextStartTime - now > 20) nextStartTime = now;     // runaway backlog -> reset
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(audioCtx.destination);
      src.start(nextStartTime);
      nextStartTime += buf.duration;
    } catch (_) { /* ignore */ }
  }

  // ---- Connection status (P3-T2) ---------------------------------------
  // Honest offline state: the UI stays usable, but we do NOT fabricate a roster unless an explicit
  // dev demo flag is set (?demo=1 or localStorage onebridge_demo=1).
  function isDemo() {
    try {
      return new URLSearchParams(location.search).get("demo") === "1"
        || localStorage.getItem("onebridge_demo") === "1";
    } catch (_) { return false; }
  }

  function setOffline(reason) {
    if (isDemo()) { enterDemoMode(reason); return; }
    markRunning(false);
    els.start.disabled = false;
    els.roster.innerHTML = '<p class="muted">No participants — the translator bot isn\'t connected.</p>';
    setStatus(`${reason || "Bot offline."} The bot may still be joining — press Start to retry.`);
  }

  // ---- Demo fallback (explicit dev flag only) --------------------------
  function enterDemoMode(reason) {
    markRunning(true);
    state.roster = [
      { id: "demo-1", name: "Ana (Spanish)" },
      { id: "demo-2", name: "Hiroshi (Japanese)" },
      { id: "demo-3", name: "You" }
    ];
    renderRoster();
    applyMuteForMode();
    setStatus(`Demo mode${reason ? " — " + reason : ""}. UI is interactive (no live bot).`);
  }

  // ---- Preferences persistence (P3-T3) ---------------------------------
  function prefsKey() {
    return "onebridge_xl_" + (state.context.meetingId || "default");
  }

  function savePrefs() {
    try {
      localStorage.setItem(prefsKey(), JSON.stringify({
        sourceLang: els.sourceLang.value,
        targetLang: els.targetLang.value,
        speakers: [...state.selected],
        mode: mode()
      }));
    } catch (_) { /* storage unavailable */ }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(prefsKey());
      if (!raw) return;
      const p = JSON.parse(raw);
      if (p.sourceLang != null) els.sourceLang.value = p.sourceLang;
      if (p.targetLang) els.targetLang.value = p.targetLang;
      if (Array.isArray(p.speakers)) state.selected = new Set(p.speakers);
      if (p.mode) {
        const radio = document.querySelector(`input[name="mode"][value="${p.mode}"]`);
        if (radio) radio.checked = true;
      }
    } catch (_) { /* ignore malformed */ }
  }

  // ---- Feed rendering ---------------------------------------------------
  function upsertFeedLine(speaker, seq, text, isFinal, cls) {
    if (!text) return;
    const key = seq != null ? `${speaker}#${seq}` : null;
    let div = key ? els.feed.querySelector(`[data-key="${escapeAttr(key)}"]`) : null;
    if (!div) {
      div = document.createElement("div");
      div.className = `voice-line ${cls || ""}`.trim();
      if (key) div.dataset.key = key;
      els.feed.prepend(div);
      while (els.feed.childElementCount > 40) els.feed.lastChild.remove();
    }
    div.textContent = `${speaker ? speaker + ": " : ""}${text}`;
    div.classList.toggle("partial", !isFinal);
    if (isFinal && key) div.removeAttribute("data-key");
  }

  function bcp47(code) {
    const map = {
      en: "en-US", es: "es-ES", hi: "hi-IN", fr: "fr-FR", de: "de-DE",
      "zh-Hans": "zh-CN", ar: "ar-SA", ja: "ja-JP", pt: "pt-PT", ru: "ru-RU"
    };
    return map[code] || code;
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }
  function escapeAttr(s) { return escapeHtml(s).replace(/"/g, "&quot;"); }

  window.addEventListener("beforeunload", () => {
    try { if (state.ws) state.ws.close(); } catch (_) { /* ignore */ }
  });
})();
