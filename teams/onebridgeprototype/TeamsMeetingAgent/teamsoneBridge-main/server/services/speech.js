// Issues a short-lived Speech authorization token for the browser Speech SDK.
// The browser never sees a key; it gets an AAD-based token tied to the Speech resource.
import { getCognitiveToken } from "./azureAuth.js";

// Returns { authorizationToken, region, voice } for SpeechSDK.fromAuthorizationToken().
export async function getSpeechToken() {
  const region = process.env.SPEECH_REGION;
  const resourceId = process.env.SPEECH_RESOURCE_ID;
  const voice = process.env.SPEECH_VOICE || "en-US-AvaMultilingualNeural";

  if (!region || !resourceId) {
    throw new Error("Speech not configured (set SPEECH_REGION and SPEECH_RESOURCE_ID)");
  }

  const aadToken = await getCognitiveToken();
  // The Speech SDK expects this exact "aad#<resourceId>#<token>" format for Entra auth.
  return { authorizationToken: `aad#${resourceId}#${aadToken}`, region, voice };
}
