import { DashboardMessage } from '../types';

/**
 * Offline mock of the `/ws/dashboard` feed. Replays a scripted wheat-deal
 * scenario emitting the EXACT backend message contract (LLD §8) so the live
 * call screen exercises the same normalization path as the real WebSocket.
 * Ported 1:1 from website/src/api/mockFeed.ts (note LEDGER uses `qty`, and the
 * payload is an object — both tolerated by useLiveCall).
 */

interface ScriptStep {
  delay: number; // ms after the previous step
  msg: DashboardMessage;
}

const SCRIPT: ScriptStep[] = [
  {
    delay: 600,
    msg: {
      type: 'TRANSCRIPT',
      payload: {
        speaker: 'B',
        name: 'David Chen',
        lang: 'EN',
        text: 'Hi Priya, I want to buy wheat. What is your rate today?',
        translated: 'नमस्ते प्रिया, मैं गेहूं खरीदना चाहता हूं। आज आपका भाव क्या है?',
        translatedLang: 'HI',
        final: true,
      },
    },
  },
  {
    delay: 2600,
    msg: {
      type: 'TRANSCRIPT',
      payload: {
        speaker: 'A',
        name: 'Priya Sharma',
        lang: 'HI',
        text: 'गेहूं का भाव आज ₹2,250 प्रति क्विंटल है।',
        translated: 'The wheat rate today is ₹2,250 per quintal.',
        translatedLang: 'EN',
        final: true,
      },
    },
  },
  {
    delay: 2600,
    msg: {
      type: 'TRANSCRIPT',
      payload: {
        speaker: 'B',
        name: 'David Chen',
        lang: 'EN',
        text: 'I heard steel in China is ₹1,00,000 per ton, so wheat should be cheaper.',
        translated: 'मैंने सुना है चीन में स्टील ₹1,00,000 प्रति टन है, तो गेहूं सस्ता होना चाहिए।',
        translatedLang: 'HI',
        final: true,
      },
    },
  },
  {
    delay: 1200,
    msg: {
      type: 'FACTCHECK',
      payload: { item: 'Steel (China)', claimed: 100000, marketPrice: 62000, currency: 'INR' },
    },
  },
  {
    delay: 900,
    msg: {
      type: 'SENTIMENT_ALERT',
      payload: {
        speaker: 'B',
        advice: 'The other party is using pressure tactics. Stay firm on your price.',
      },
    },
  },
  {
    delay: 2400,
    msg: {
      type: 'TRANSCRIPT',
      payload: {
        speaker: 'A',
        name: 'Priya Sharma',
        lang: 'HI',
        text: 'ठीक है, मैं 50 क्विंटल ₹2,250 के भाव से दे सकती हूं।',
        translated: 'Okay, I can give 50 quintals at the rate of ₹2,250.',
        translatedLang: 'EN',
        final: true,
      },
    },
  },
  {
    delay: 1400,
    msg: {
      type: 'LEDGER',
      payload: {
        state: 'AWAITING_CONFIRMATION',
        item: 'Wheat',
        qty: 50,
        price: 2250,
        currency: 'INR',
        confirmedA: true,
        confirmedB: false,
      },
    },
  },
  {
    delay: 3200,
    msg: {
      type: 'LEDGER',
      payload: {
        state: 'CONFIRMED',
        item: 'Wheat',
        qty: 50,
        price: 2250,
        currency: 'INR',
        confirmedA: true,
        confirmedB: true,
      },
    },
  },
];

/** Starts the scripted feed; returns a stop() to cancel pending timers. */
export function startMockFeed(onMessage: (msg: DashboardMessage) => void): () => void {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let elapsed = 0;
  for (const step of SCRIPT) {
    elapsed += step.delay;
    timers.push(setTimeout(() => onMessage(step.msg), elapsed));
  }
  return () => timers.forEach(clearTimeout);
}
