// Issues a short-lived Speech authorization token for the browser Speech SDK.
// Uses the Speech subscription key (SWA managed functions have no managed identity, so AAD via
// DefaultAzureCredential is unavailable here).

async function getSpeechToken() {
  const region = process.env.SPEECH_REGION;
  const key = process.env.SPEECH_KEY;
  const voice = process.env.SPEECH_VOICE || "en-US-AvaMultilingualNeural";

  if (!region || !key) {
    throw new Error("Speech not configured (set SPEECH_REGION and SPEECH_KEY)");
  }

  const res = await fetch(`https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`, {
    method: "POST",
    headers: { "Ocp-Apim-Subscription-Key": key, "Content-Length": "0" }
  });
  if (!res.ok) {
    throw new Error(`issueToken ${res.status}`);
  }
  const authorizationToken = await res.text();
  return { authorizationToken, region, voice };
}

module.exports = { getSpeechToken };
