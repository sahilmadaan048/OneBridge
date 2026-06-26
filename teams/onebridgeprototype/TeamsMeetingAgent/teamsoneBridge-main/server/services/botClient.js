// Thin client for the media bot host (Agent.Teams) — local Express dev parity of
// api/src/services/botClient.js. See that file for the full description.

import crypto from "crypto";

const BOT_HOST = process.env.BOT_HOST || "onebridgebot8670.southeastasia.cloudapp.azure.com";

export function hubUrl() {
  return `wss://${BOT_HOST}/hub`;
}

export function newSessionId() {
  return crypto.randomUUID();
}

export function newToken(sessionId) {
  return crypto.createHash("sha256").update(`${sessionId}:${Date.now()}`).digest("hex").slice(0, 32);
}

export async function joinCall(joinUrl) {
  const res = await fetch(`https://${BOT_HOST}/joinCall`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ joinUrl })
  });
  if (!res.ok) throw new Error(`joinCall ${res.status}`);
  return res.json().catch(() => ({}));
}

export async function leaveCall(joinUrl, sessionId) {
  const res = await fetch(`https://${BOT_HOST}/leaveCall`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ joinUrl, sessionId })
  });
  if (!res.ok) throw new Error(`leaveCall ${res.status}`);
  return res.json().catch(() => ({}));
}

export { BOT_HOST };
