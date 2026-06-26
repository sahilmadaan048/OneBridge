import { Alert } from 'react-native';
import { Participant, FeatureFlags, Ledger } from '../types';
import { config } from '../api/config';
import { handleMakeCall } from '../services/setuCall';
import { showToast } from './toast';

/**
 * Shared entry point for starting a two-party bridge call from any screen
 * (contacts quick-call, new-call form, room builder).
 *
 * Flow: the current user is Speaker A (their number comes from Profile →
 * "My phone number"); the chosen contact is Speaker B. We trigger the backend's
 * real `setu/start-browser` endpoint (which Twilio-calls both numbers at once)
 * via the `setuCall` service and return a synthetic callId to route to
 * `/call/<callId>`.
 *
 * Callers own the `callDraft` store (so the live screen shows the right
 * participants) — this helper only handles validation + the network trigger.
 *
 * In mock mode no network call happens and a synthetic callId is returned, so
 * the whole flow is demoable offline.
 */
export interface StartArgs {
  myPhone: string;
  myLanguage: string;
  speakerB: Participant;
  features: FeatureFlags;
  personaId?: string;
  /** Override Speaker A's number/language (e.g. the New Call form where A is typed). Defaults to the host. */
  speakerAPhone?: string;
  speakerALang?: string;
}

const CALL_SUCCESS_MESSAGE =
  'Calling both phones now — please answer both to start the AI conversation.';

/** Synthetic local id used to route the live dashboard screen. */
function synthCallId(): string {
  return 'BR' + Math.random().toString(36).slice(2, 10).toUpperCase();
}

export async function beginBridgeCall(args: StartArgs): Promise<string | null> {
  const { speakerB } = args;
  const speakerAPhone = args.speakerAPhone ?? args.myPhone;

  console.log(
    '[beginBridgeCall] useMock=', config.useMock,
    'speakerAPhone=', JSON.stringify(speakerAPhone),
    'speakerBPhone=', JSON.stringify(speakerB.phone)
  );

  if (!config.useMock && speakerAPhone.trim().length < 6) {
    Alert.alert(
      'Add Speaker A’s number',
      'OneBridge calls Speaker A as the first leg to bridge the call. Set "My phone number" in Profile or enter it on the New Call form.'
    );
    return null;
  }

  // Mock mode: stay fully demoable offline — no network call.
  if (config.useMock) {
    showToast(CALL_SUCCESS_MESSAGE);
    return synthCallId();
  }

  try {
    await handleMakeCall(speakerAPhone, speakerB.phone);
    showToast(CALL_SUCCESS_MESSAGE);
    return synthCallId();
  } catch (e) {
    const msg =
      e instanceof Error && e.message.trim()
        ? e.message.trim()
        : 'Could not reach the backend. Check it is running and EXPO_PUBLIC_API_BASE points at your PC LAN IP.';
    showToast(msg);
    return null;
  }
}

/** An empty IDLE ledger placeholder shown on a live call until a LEDGER frame arrives. */
export function idleLedger(): Ledger {
  return {
    state: 'IDLE',
    item: '—',
    quantity: 0,
    price: 0,
    currency: 'INR',
    confirmedA: false,
    confirmedB: false,
    updatedAt: Date.now(),
  };
}
