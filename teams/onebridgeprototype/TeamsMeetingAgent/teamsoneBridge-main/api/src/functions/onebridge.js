const { app } = require("@azure/functions");
const { translateText } = require("../services/translator");
const { getSpeechToken } = require("../services/speech");
const { hubUrl, newSessionId, newToken, joinCall, leaveCall, speakToMeeting } = require("../services/botClient");
const {
  suggestSolution,
  generateNotes,
  draftEmail,
  estimateCost,
  flagRisks,
  suggestQuestions,
  handleObjection,
  askOnebridge
} = require("../services/openai");
const {
  translateStub,
  suggestStub,
  notesStub,
  emailStub,
  costStub,
  riskStub,
  questionsStub,
  objectionStub,
  askStub
} = require("../services/stubs");

function isIncognito(request) {
  return request.headers.get("x-onebridge-incognito") === "true";
}

// Registers a POST route that calls a live service with a stub fallback.
// The service receives (text, context). Incognito always returns the stub.
function register(route, name, live, stub) {
  app.http(name, {
    methods: ["POST"],
    authLevel: "anonymous",
    route,
    handler: async (request, context) => {
      const body = await request.json().catch(() => ({}));
      const { text, context: meetingContext = "" } = body;
      if (!text) {
        return { status: 400, jsonBody: { error: "Missing 'text'" } };
      }
      if (isIncognito(request)) {
        return { jsonBody: stub(text) };
      }
      try {
        return { jsonBody: await live(text, meetingContext) };
      } catch (err) {
        context.warn(`[${name}] falling back to stub: ${err.message}`);
        return { jsonBody: stub(text) };
      }
    }
  });
}

app.http("health", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "health",
  handler: async () => ({ jsonBody: { status: "ok" } })
});

// Public feature flags the frontend reads at load (P2-T0). Sourced from env so each environment
// can toggle capabilities; defaults mirror the Phase 1 rollout.
function flag(name, def) {
  const v = process.env[name];
  if (v == null || v === "") return def;
  return v === "true" || v === "1";
}

app.http("config", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "config",
  handler: async () => ({
    jsonBody: {
      flags: {
        streamingTranslation: flag("FEATURE_STREAMING_TRANSLATION", true),
        botNeuralAudio: flag("FEATURE_BOT_NEURAL_AUDIO", true),
        liveTranscriptToAgents: flag("FEATURE_LIVE_TRANSCRIPT", true)
      }
    }
  })
});

app.http("speech-token", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "speech-token",
  handler: async (_request, context) => {
    try {
      return { jsonBody: await getSpeechToken() };
    } catch (err) {
      context.warn(`[speech-token] ${err.message}`);
      return { status: 503, jsonBody: { error: err.message } };
    }
  }
});

// Ask-the-meeting: the bot answers the question and speaks it aloud into the meeting for everyone.
app.http("speak-to-meeting", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "speak-to-meeting",
  handler: async (request, context) => {
    const body = await request.json().catch(() => ({}));
    if (!body.text) {
      return { status: 400, jsonBody: { error: "Missing 'text'" } };
    }
    try {
      await speakToMeeting(body.text);
      return { jsonBody: { ok: true } };
    } catch (err) {
      context.warn(`[speak-to-meeting] ${err.message}`);
      return { status: 502, jsonBody: { error: "The bot could not speak into the meeting. Is the translator running?" } };
    }
  }
});

// Translator control plane: start a session (idempotently joins the media bot) / stop a session.
app.http("translate-session", {
  methods: ["POST", "DELETE"],
  authLevel: "anonymous",
  route: "translate/session",
  handler: async (request, context) => {
    const body = await request.json().catch(() => ({}));
    if (request.method === "DELETE") {
      // §5: do NOT force the bot to leave here — other users may still be translating. The hub
      // ref-counts connections and leaves only when the last one closes.
      return { jsonBody: { ok: true } };
    }
    if (!body.joinUrl) {
      return { status: 400, jsonBody: { error: "Missing 'joinUrl'" } };
    }
    const sessionId = newSessionId();
    try {
      await joinCall(body.joinUrl);
    } catch (err) {
      context.warn(`[translate/session] joinCall failed: ${err.message}`);
    }
    return { jsonBody: { sessionId, hubUrl: hubUrl(), token: newToken(sessionId, body.meetingId, body.userId) } };
  }
});

// §2: passive "observe" — idempotently join the bot so the meeting is transcribed into the agent
// context even when no translator session is active. Returns a hub URL + token; the panel opens a
// listen-only connection (no speakers, no target language) and feeds `transcript` into context.
app.http("observe", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "observe",
  handler: async (request, context) => {
    const body = await request.json().catch(() => ({}));
    if (!body.joinUrl) {
      return { status: 400, jsonBody: { error: "Missing 'joinUrl'" } };
    }
    try {
      await joinCall(body.joinUrl);
    } catch (err) {
      context.warn(`[observe] joinCall failed: ${err.message}`);
    }
    return { jsonBody: { hubUrl: hubUrl(), token: newToken(newSessionId(), body.meetingId, body.userId) } };
  }
});

app.http("translate", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "translate",
  handler: async (request, context) => {
    const body = await request.json().catch(() => ({}));
    const { text, to = "en" } = body;
    if (!text) {
      return { status: 400, jsonBody: { error: "Missing 'text'" } };
    }
    if (isIncognito(request)) {
      return { jsonBody: translateStub(text) };
    }
    try {
      return { jsonBody: await translateText(text, to) };
    } catch (err) {
      context.warn(`[translate] falling back to stub: ${err.message}`);
      return { jsonBody: translateStub(text) };
    }
  }
});

register("suggest", "suggest", suggestSolution, suggestStub);
register("notes", "notes", generateNotes, notesStub);
register("email", "email", draftEmail, emailStub);
register("cost", "cost", estimateCost, costStub);
register("risk", "risk", flagRisks, riskStub);
register("questions", "questions", suggestQuestions, questionsStub);
register("objection", "objection", handleObjection, objectionStub);
register("ask", "ask", askOnebridge, askStub);
