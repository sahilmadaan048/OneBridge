import { apiUrl, config } from './config';
import { FeatureFlags } from '../types';

/**
 * REST client for the OneBridge backend.
 *
 * The backend's real, working call-start endpoint today is the legacy
 * browser-trigger (TwilioWebhookController#startSetuCallBrowser):
 *
 *   GET /api/voice/setu/start-browser?speakerA=<phone>&speakerB=<phone>
 *
 * It places Twilio outbound calls to BOTH numbers at once and bridges them
 * (Speaker A is always treated as Hindi, Speaker B as English by the backend's
 * Deepgram pipeline). It returns a plain-text body with the two Twilio Call
 * SIDs — there is no JSON callId, and feature flags / persona / languages are
 * not consumed server-side yet.
 *
 * We therefore:
 *  - send the two phone numbers (the part the backend honors today), and
 *  - additionally append feature/persona/language hints as query params. Spring
 *    silently ignores unknown query params, so the call keeps working now and
 *    these become real "triggers" the moment the backend chooses to read them.
 *
 * Everything has a mock fallback so the app stays fully demoable offline.
 */

export interface StartBridgeOptions {
  features: FeatureFlags;
  personaId?: string;
  speakerALang?: string;
  speakerBLang?: string;
  orgId?: number;
}

export interface StartBridgeResult {
  /** Synthetic local id used to route the live dashboard screen. */
  callId: string;
  /** Raw backend response text (call SIDs) when live; empty in mock. */
  raw: string;
  ok: boolean;
}

function synthCallId(): string {
  return 'BR' + Math.random().toString(36).slice(2, 10).toUpperCase();
}

/**
 * Reduce a phone number to digits only, stripping '+', spaces, dashes and any
 * other punctuation. The backend's `setu/start-browser` endpoint requires the
 * country code + digits with NO leading '+' (e.g. "919057971257").
 */
export function normalizePhone(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

export const apiClient = {
  /**
   * Start a two-party bridge call. Maps to the backend's real
   * `setu/start-browser` endpoint when not in mock mode.
   */
  async startBridgeCall(
    speakerAPhone: string,
    speakerBPhone: string,
    opts: StartBridgeOptions
  ): Promise<StartBridgeResult> {
    const a = normalizePhone(speakerAPhone);
    const b = normalizePhone(speakerBPhone);

    if (config.useMock) {
      return { callId: synthCallId(), raw: '', ok: true };
    }

    // Feature flags + persona + languages travel as harmless extra query params
    // (ignored by the current backend; ready to become triggers later).
    const f = opts.features;
    const params = new URLSearchParams({
      speakerA: a,
      speakerB: b,
      orgId: String(opts.orgId ?? config.orgId),
      transcription: String(f.transcription),
      factCheck: String(f.oneBridgeSuggestion),
      heyOneBridge: String(f.heyOneBridge),
      ledger: String(f.meetingTranscript),
    });
    if (opts.personaId) params.set('persona', opts.personaId);
    if (opts.speakerALang) params.set('langA', opts.speakerALang);
    if (opts.speakerBLang) params.set('langB', opts.speakerBLang);

    const res = await fetch(apiUrl(`/api/voice/setu/start-browser?${params.toString()}`), {
      method: 'GET',
    });
    const raw = await res.text().catch(() => '');
    // The endpoint returns plain text (the two Call SIDs). Treat a non-2xx
    // response OR a body containing "FAILED" as a failure.
    const ok = res.ok && !raw.includes('FAILED');
    return { callId: synthCallId(), raw, ok };
  },

  /**
   * "Hey OneBridge" in-call agent. The backend endpoint is not built yet
   * (LLD §9), so we always fall back to a local canned answer for now.
   */
  async ask(_callId: string, question: string): Promise<{ answer: string }> {
    return { answer: localHeyAnswer(question) };
  },

  /** Minutes-of-Meeting PDF URL (future backend endpoint). */
  momPdfUrl(callId: string): string {
    return apiUrl(`/api/calls/${encodeURIComponent(callId)}/mom.pdf`);
  },
};

/** Canned answers for the Hey OneBridge agent (mirrors the in-app demo). */
export function localHeyAnswer(q: string): string {
  const s = q.toLowerCase();
  if (s.includes('wheat') && s.includes('price'))
    return "Today's mandi rate for wheat is about ₹2,180–₹2,260 per quintal. The quoted ₹2,250 is within the fair market range.";
  if (s.includes('summ'))
    return 'So far: 50 quintals of wheat at ₹2,250/quintal (₹1,12,500 total). Both parties are reviewing the agreement ledger before confirming.';
  if (s.includes('fair') || s.includes('2,250') || s.includes('2250'))
    return '₹2,250/quintal is fair — it sits near the upper end of today’s ₹2,180–₹2,260 market band. No overpricing detected.';
  if (s.includes('document') || s.includes('paper'))
    return 'For a domestic wheat trade you typically need a tax invoice, an e-way bill for transport, and a weighbridge slip. I can prepare a checklist.';
  if (s.includes('translate'))
    return 'The last line translated: “Okay, I can give 50 quintals at the rate of ₹2,250.”';
  return 'Here to help. I can check live prices, summarize the deal, verify fairness, or translate anything said on the call — just ask.';
}
