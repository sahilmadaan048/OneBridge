/**
 * Make Call API integration for the OneBridge Setu bridge endpoint.
 *
 * Reads the backend base URL from `EXPO_PUBLIC_API_BASE` (the Expo-inlined
 * env var, defaults to "http://localhost:8080") and triggers the backend's
 * two-party browser-start endpoint, which Twilio calls both numbers and
 * bridges them.
 */

const API_BASE = process.env.EXPO_PUBLIC_API_BASE || "http://localhost:8080";

/** Reduce a phone number to digits only (strip '+', spaces, dashes, punctuation). */
function normalizePhone(n: string): string {
  return n.replace(/[^\d]/g, "");
}

/**
 * Start a two-party bridge call between Speaker A and Speaker B.
 *
 * @param speakerARaw - Speaker A's phone number (any format).
 * @param speakerBRaw - Speaker B's phone number (any format).
 * @returns The backend's plain-text response (the Twilio Call SIDs) on success.
 * @throws Error if either number is empty after normalizing, or if the request fails.
 */
export async function handleMakeCall(
  speakerARaw: string,
  speakerBRaw: string
): Promise<string> {
  const speakerA = normalizePhone(speakerARaw);
  const speakerB = normalizePhone(speakerBRaw);

  if (!speakerA || !speakerB) {
    throw new Error("Both numbers are required");
  }

  const url = `${API_BASE}/api/voice/setu/start-browser?speakerA=${speakerA}&speakerB=${speakerB}`;
  console.log("[setuCall] API_BASE=", API_BASE, "requesting:", url);

  const res = await fetch(url, { method: "GET" });

  const text = await res.text();
  console.log("[setuCall] status:", res.status, "body:", text);

  if (!res.ok || text.includes("FAILED")) {
    throw new Error(text);
  }

  return text;
}
