import express from "express";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

import { translateText } from "./services/translator.js";
import { getSpeechToken } from "./services/speech.js";
import { hubUrl, newSessionId, newToken, joinCall, leaveCall } from "./services/botClient.js";
import {
  suggestSolution,
  generateNotes,
  draftEmail,
  estimateCost,
  flagRisks,
  suggestQuestions,
  handleObjection,
  askOnebridge
} from "./services/openai.js";
import {
  translateStub,
  suggestStub,
  notesStub,
  emailStub,
  costStub,
  riskStub,
  questionsStub,
  objectionStub,
  askStub
} from "./services/stubs.js";

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), ".env") });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3978;

app.use(express.json());

// Parse the incognito flag once for every request.
app.use((req, _res, next) => {
  req.incognito = req.header("x-onebridge-incognito") === "true";
  next();
});

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

// Issues a Speech auth token for the in-browser voice agent (no key reaches the browser).
app.get("/api/speech-token", async (_req, res) => {
  try {
    res.json(await getSpeechToken());
  } catch (err) {
    res.status(503).json({ error: err.message });
  }
});

// Translator control plane: summon the media bot (idempotently) and hand the page the hub URL.
app.post("/api/translate/session", async (req, res) => {
  const { joinUrl } = req.body || {};
  if (!joinUrl) {
    return res.status(400).json({ error: "Missing 'joinUrl'" });
  }
  const sessionId = newSessionId();
  try {
    await joinCall(joinUrl);
  } catch (err) {
    console.warn(`[translate/session] joinCall failed: ${err.message}`);
    // Still return a session so the page can run in demo mode if the bot is offline.
  }
  res.json({ sessionId, hubUrl: hubUrl(), token: newToken(sessionId) });
});

app.delete("/api/translate/session", async (req, res) => {
  const { sessionId, joinUrl } = req.body || {};
  try {
    if (joinUrl) await leaveCall(joinUrl, sessionId);
  } catch (err) {
    console.warn(`[translate/session] leaveCall failed: ${err.message}`);
  }
  res.json({ ok: true });
});

// Registers a POST route that calls a live service with a stub fallback.
function register(route, live, stub) {
  app.post(`/api/${route}`, async (req, res) => {
    const { text, context = "" } = req.body || {};
    if (!text) {
      return res.status(400).json({ error: "Missing 'text'" });
    }
    if (req.incognito) {
      return res.json(stub(text));
    }
    try {
      res.json(await live(text, context));
    } catch (err) {
      console.warn(`[${route}] falling back to stub: ${err.message}`);
      res.json(stub(text));
    }
  });
}

// Translate is special (target language + translator service).
app.post("/api/translate", async (req, res) => {
  const { text, to = "en" } = req.body || {};
  if (!text) {
    return res.status(400).json({ error: "Missing 'text'" });
  }
  if (req.incognito) {
    return res.json(translateStub(text));
  }
  try {
    res.json(await translateText(text, to));
  } catch (err) {
    console.warn(`[translate] falling back to stub: ${err.message}`);
    res.json(translateStub(text));
  }
});

register("suggest", suggestSolution, suggestStub);
register("notes", generateNotes, notesStub);
register("email", draftEmail, emailStub);
register("cost", estimateCost, costStub);
register("risk", flagRisks, riskStub);
register("questions", suggestQuestions, questionsStub);
register("objection", handleObjection, objectionStub);
register("ask", askOnebridge, askStub);

// Serve the static UI (public/) from the same origin to avoid CORS in Teams.
app.use(express.static(path.join(__dirname, "..", "public")));

app.listen(PORT, () => {
  console.log(`Onebridge backend listening on http://localhost:${PORT}`);
  console.log(`  Health: http://localhost:${PORT}/api/health`);
});
