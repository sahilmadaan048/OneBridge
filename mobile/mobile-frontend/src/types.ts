/**
 * OneBridge domain types — mirror the backend dashboard WebSocket contract (LLD §8).
 * Front-ends should code defensively against unknown message types.
 */

export type SpeakerId = 'A' | 'B';

/**
 * Short language token (e.g. 'EN', 'HI', 'ES'). OneBridge now bridges many
 * languages, not just Hindi↔English — see the full catalogue in
 * src/data/languages.ts. Kept as a string so new languages need no type change.
 */
export type LangCode = string;

export interface Language {
  code: LangCode;
  label: string;
  native: string;
  flag: string;
}

/** A voice persona used to synthesize translated audio (Profile → Persona). */
export interface Persona {
  id: string;
  name: string;
  gender: 'male' | 'female' | 'custom';
  description: string;
  accent: string;
  icon: string;
}

/** An entry from the device address book (simulated for the demo). */
export interface Contact {
  id: string;
  name: string;
  phone: string;
  /** Whether this contact already has OneBridge installed. */
  hasApp: boolean;
}

/** One member of a (possibly multi-party) bridge call. */
export interface Participant {
  id: string;
  name: string;
  phone: string;
  lang: LangCode;
  hasApp: boolean;
}

/** Feature toggles configured on the Profile screen. */
export interface FeatureFlags {
  transcription: boolean;
  oneBridgeSuggestion: boolean;
  heyOneBridge: boolean;
  meetingTranscript: boolean;
}

export type FeatureKey = keyof FeatureFlags;

export interface TranscriptLine {
  id: string;
  speaker: SpeakerId;
  name: string;
  lang: LangCode;
  text: string;
  translated?: string;
  translatedLang?: LangCode;
  final: boolean;
  timestamp: number;
}

export type AlertKind = 'sentiment' | 'factcheck';

export interface SentimentAlert {
  id: string;
  kind: 'sentiment';
  speaker: SpeakerId;
  advice: string;
  timestamp: number;
}

export interface FactCheckAlert {
  id: string;
  kind: 'factcheck';
  item: string;
  claimed: number;
  marketPrice: number;
  currency: string;
  timestamp: number;
}

export type CallAlert = SentimentAlert | FactCheckAlert;

export type LedgerState = 'IDLE' | 'AWAITING_CONFIRMATION' | 'CONFIRMED';

export interface Ledger {
  state: LedgerState;
  item: string;
  quantity: number;
  price: number;
  currency: string;
  confirmedA: boolean;
  confirmedB: boolean;
  updatedAt: number;
}

/**
 * Dashboard WebSocket contract (LLD §8). Mirrors website/src/types.ts so all
 * surfaces consume the backend `/ws/dashboard` feed identically. Front-ends must
 * tolerate unknown `type` values and a `payload` that is either a JSON object
 * (the contract) or a JSON string (current backend behavior).
 */
export type DashboardMessageType =
  | 'TRANSCRIPT'
  | 'TRANSLATION'
  | 'SENTIMENT_ALERT'
  | 'FACTCHECK'
  | 'LEDGER';

export interface DashboardMessage {
  type: DashboardMessageType | string;
  payload: unknown;
}

export type CallStatus = 'connecting' | 'live' | 'completed' | 'missed';

export interface CallRecord {
  id: string;
  title: string;
  speakerA: { name: string; phone: string; lang: LangCode };
  speakerB: { name: string; phone: string; lang: LangCode };
  /** Full participant list for multi-party bridge calls (optional). */
  participants?: Participant[];
  status: CallStatus;
  startedAt: number;
  durationSec?: number;
  dealConfirmed: boolean;
  ledger?: Ledger;
  preview?: string;
  /** One-line AI summary shown in History / Ledger log. */
  summary?: string;
}
