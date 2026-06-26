import fetch from "node-fetch";

const ENDPOINT = "https://api.cognitive.microsofttranslator.com/translate";

// Returns { translated, from } or throws. The route layer handles fallback.
export async function translateText(text, to = "en") {
  const key = process.env.TRANSLATOR_KEY;
  const region = process.env.TRANSLATOR_REGION;

  if (!key || !region) {
    throw new Error("Translator key/region not configured");
  }

  const url = `${ENDPOINT}?api-version=3.0&to=${encodeURIComponent(to)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": key,
      "Ocp-Apim-Subscription-Region": region,
      "Content-Type": "application/json"
    },
    body: JSON.stringify([{ Text: text }])
  });

  if (!res.ok) {
    throw new Error(`Translator API error: ${res.status}`);
  }

  const data = await res.json();
  const entry = data[0];
  return {
    translated: entry.translations[0].text,
    from: entry.detectedLanguage ? entry.detectedLanguage.language : "unknown"
  };
}
