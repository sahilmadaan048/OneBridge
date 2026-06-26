// Thin client for the media bot host (Agent.Teams). The bot owns the realtime hub and the
// translation pipeline; the app backend only asks it to join/leave a meeting and tells the
// Translator page where the hub lives.
//
// Configure BOT_HOST (DNS of the Windows VM hosting the bot). The hub is served over WSS on the
// same host. No secrets are exchanged here; the session token is a short-lived pairing id.

const crypto = require("crypto");

const BOT_HOST = process.env.BOT_HOST || "onebridgebot8670.southeastasia.cloudapp.azure.com";

function hubUrl() {
  return `wss://${BOT_HOST}/hub`;
}

function newSessionId() {
  return crypto.randomUUID();
}

function b64url(buf) {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Short-lived hub access token bound to the session/meeting/user (P4-T1). When
// HUB_TOKEN_SIGNING_KEY is set it is HMAC-SHA256 signed so the bot can verify it; otherwise an
// unsigned payload is returned (the bot accepts it only when Hub:RequireAuth is off).
function newToken(sessionId, meetingId, userId) {
  const payload = b64url(Buffer.from(JSON.stringify({
    sid: sessionId,
    mid: meetingId || null,
    uid: userId || null,
    exp: Math.floor(Date.now() / 1000) + 3600
  })));
  const key = process.env.HUB_TOKEN_SIGNING_KEY || "";
  if (!key) return payload; // unsigned fallback
  const sig = b64url(crypto.createHmac("sha256", key).update(payload).digest());
  return `${payload}.${sig}`;
}

async function joinCall(joinUrl) {
  const res = await fetch(`https://${BOT_HOST}/joinCall`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ joinUrl })
  });
  if (!res.ok) {
    throw new Error(`joinCall ${res.status}`);
  }
  return res.json().catch(() => ({}));
}

async function leaveCall(joinUrl, sessionId) {
  const res = await fetch(`https://${BOT_HOST}/leaveCall`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ joinUrl, sessionId })
  });
  if (!res.ok) {
    throw new Error(`leaveCall ${res.status}`);
  }
  return res.json().catch(() => ({}));
}

// Ask the in-meeting bot to answer a question and speak it aloud into the meeting for everyone.
async function speakToMeeting(text) {
  const res = await fetch(`https://${BOT_HOST}/speakToMeeting`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text })
  });
  if (!res.ok) {
    throw new Error(`speakToMeeting ${res.status}`);
  }
  return res.json().catch(() => ({}));
}

module.exports = { BOT_HOST, hubUrl, newSessionId, newToken, joinCall, leaveCall, speakToMeeting };
