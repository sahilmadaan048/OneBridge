// Uses global fetch (Node 18+ on Azure Functions). Entra (AAD) auth via @azure/identity.
const { getCognitiveToken } = require("./azureAuth");

const ENGLISH = "Always respond in English, regardless of the input language.";

// Builds the user message, optionally prefixed with accumulated meeting context.
function withContext(context, text) {
  if (context && context.trim()) {
    return `Meeting context so far:\n${context.trim()}\n\nLatest input:\n${text}`;
  }
  return text;
}

async function chat(systemPrompt, userText, { json = true } = {}) {
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT;
  const key = process.env.AZURE_OPENAI_KEY;
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT;

  if (!endpoint || !deployment) {
    throw new Error("Azure OpenAI not configured");
  }

  const url = `${endpoint}/openai/deployments/${deployment}/chat/completions?api-version=2024-02-15-preview`;
  const body = {
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userText }
    ],
    temperature: 0.4
  };
  if (json) {
    body.response_format = { type: "json_object" };
  }

  // Prefer an API key if provided; otherwise use Microsoft Entra (AAD) auth.
  const headers = { "Content-Type": "application/json" };
  if (key) {
    headers["api-key"] = key;
  } else {
    headers["Authorization"] = `Bearer ${await getCognitiveToken()}`;
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    throw new Error(`Azure OpenAI error: ${res.status}`);
  }

  const data = await res.json();
  const content = data.choices[0].message.content;
  return json ? JSON.parse(content) : content;
}

async function suggestSolution(text, context) {
  const system =
    "You are Onebridge, an AI meeting assistant for Microsoft consultants. " +
    "Given the client requirement, propose a concise Azure architecture. " +
    ENGLISH +
    ' Return JSON: { "summary": string, "services": string[] }.';
  return chat(system, withContext(context, text));
}

async function generateNotes(text, context) {
  const system =
    "You are Onebridge. Summarize the meeting into decisions and action items. " +
    ENGLISH +
    ' Return JSON: { "summary": string[], "actions": string[] }.';
  return chat(system, withContext(context, text));
}

async function draftEmail(text, context) {
  const system =
    "You are Onebridge. Write a concise, professional follow-up email to the client " +
    "summarizing the meeting and next steps. " +
    ENGLISH +
    ' Return JSON: { "subject": string, "body": string }. ' +
    "The body should use short paragraphs and a bullet list of next steps.";
  return chat(system, withContext(context, text));
}

async function estimateCost(text, context) {
  const system =
    "You are Onebridge, an Azure cost advisor. Based on the proposed solution or requirement, " +
    "give a rough MONTHLY Azure cost estimate in USD. Be clear these are ballpark figures. " +
    ENGLISH +
    ' Return JSON: { "total": string, "items": [{ "service": string, "estimate": string }], "assumptions": string[] }.';
  return chat(system, withContext(context, text));
}

async function flagRisks(text, context) {
  const system =
    "You are Onebridge, a risk and compliance scanner. Identify any data privacy, PII, " +
    "data residency, security, or compliance concerns in the input. " +
    ENGLISH +
    ' Return JSON: { "flags": [{ "type": string, "detail": string, "severity": "low"|"medium"|"high" }] }. ' +
    "If nothing is found, return an empty flags array.";
  return chat(system, withContext(context, text));
}

async function suggestQuestions(text, context) {
  const system =
    "You are Onebridge. Suggest smart discovery questions the consultant should ask the client next " +
    "to clarify requirements, scope, and constraints. " +
    ENGLISH +
    ' Return JSON: { "questions": string[] }.';
  return chat(system, withContext(context, text));
}

async function handleObjection(text, context) {
  const system =
    "You are Onebridge, a sales engineering coach. The input is a client concern or objection. " +
    "Draft a confident, honest response the consultant can use, plus a one-line talking point. " +
    ENGLISH +
    ' Return JSON: { "response": string, "talkingPoint": string }.';
  return chat(system, withContext(context, text));
}

async function askOnebridge(text, context) {
  const system =
    "You are Onebridge, an AI meeting assistant for Microsoft consultants. " +
    "Answer the consultant's question using the meeting context when relevant. Be concise and practical. " +
    ENGLISH +
    " Respond in plain text using short paragraphs or bullet points.";
  return { answer: await chat(system, withContext(context, text), { json: false }) };
}

module.exports = {
  suggestSolution,
  generateNotes,
  draftEmail,
  estimateCost,
  flagRisks,
  suggestQuestions,
  handleObjection,
  askOnebridge
};
