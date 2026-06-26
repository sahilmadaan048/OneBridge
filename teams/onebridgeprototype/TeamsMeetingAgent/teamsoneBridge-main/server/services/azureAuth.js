// Shared Microsoft Entra (AAD) token helper for Cognitive Services (Speech + Azure OpenAI).
// Uses DefaultAzureCredential, so `az login` (local) or a managed identity (cloud) just works.
import { DefaultAzureCredential } from "@azure/identity";

const SCOPE = "https://cognitiveservices.azure.com/.default";
const credential = new DefaultAzureCredential();

let cached = null; // { token, expiresOnTimestamp }

// Returns a bearer token for Cognitive Services, cached until ~2 min before expiry.
export async function getCognitiveToken() {
  const now = Date.now();
  if (cached && cached.expiresOnTimestamp - now > 120000) {
    return cached.token;
  }
  const result = await credential.getToken(SCOPE);
  cached = { token: result.token, expiresOnTimestamp: result.expiresOnTimestamp };
  return result.token;
}
