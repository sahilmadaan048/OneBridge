import { CallRecord, TranscriptLine, CallAlert, Ledger } from './types';

/**
 * Mock data used until Abhijit's stable Call API + /ws/dashboard feed are wired in
 * (PRD §6.1 FR-4, LLD §9). Keeps the UI fully demoable offline.
 */

export const recentCalls: CallRecord[] = [
  {
    id: 'call-1024',
    title: 'Wheat deal — Priya × David',
    speakerA: { name: 'Priya Sharma', phone: '+91 98765 43210', lang: 'HI' },
    speakerB: { name: 'David Chen', phone: '+1 415 555 0132', lang: 'EN' },
    status: 'completed',
    startedAt: Date.now() - 1000 * 60 * 32,
    durationSec: 414,
    dealConfirmed: true,
    preview: 'Agreed 50 quintals wheat @ ₹2,250/quintal.',
    ledger: {
      state: 'CONFIRMED',
      item: 'Wheat',
      quantity: 50,
      price: 2250,
      currency: 'INR',
      confirmedA: true,
      confirmedB: true,
      updatedAt: Date.now() - 1000 * 60 * 33,
    },
  },
  {
    id: 'call-1023',
    title: 'Steel pricing — supplier call',
    speakerA: { name: 'Ravi Kumar', phone: '+91 90123 45678', lang: 'HI' },
    speakerB: { name: 'Mark Olsen', phone: '+1 312 555 0198', lang: 'EN' },
    status: 'completed',
    startedAt: Date.now() - 1000 * 60 * 60 * 4,
    durationSec: 268,
    dealConfirmed: false,
    preview: 'Fact-check flagged: claimed steel ₹1,00,000/ton.',
  },
  {
    id: 'call-1022',
    title: 'Rice export inquiry',
    speakerA: { name: 'Anita Desai', phone: '+91 98200 11223', lang: 'HI' },
    speakerB: { name: 'Sofia Rossi', phone: '+39 06 555 0144', lang: 'EN' },
    status: 'missed',
    startedAt: Date.now() - 1000 * 60 * 60 * 27,
    dealConfirmed: false,
    preview: 'Missed call — no answer from Speaker B.',
  },
];

export const sampleTranscript: TranscriptLine[] = [
  {
    id: 't1',
    speaker: 'B',
    name: 'David Chen',
    lang: 'EN',
    text: 'Hi Priya, I want to buy wheat. What is your rate today?',
    translated: 'नमस्ते प्रिया, मैं गेहूं खरीदना चाहता हूं। आज आपका भाव क्या है?',
    translatedLang: 'HI',
    final: true,
    timestamp: Date.now() - 1000 * 90,
  },
  {
    id: 't2',
    speaker: 'A',
    name: 'Priya Sharma',
    lang: 'HI',
    text: 'गेहूं का भाव आज ₹2,250 प्रति क्विंटल है।',
    translated: 'The wheat rate today is ₹2,250 per quintal.',
    translatedLang: 'EN',
    final: true,
    timestamp: Date.now() - 1000 * 72,
  },
  {
    id: 't3',
    speaker: 'B',
    name: 'David Chen',
    lang: 'EN',
    text: 'I heard steel in China is ₹1,00,000 per ton, so wheat should be cheaper.',
    translated: 'मैंने सुना है चीन में स्टील ₹1,00,000 प्रति टन है, तो गेहूं सस्ता होना चाहिए।',
    translatedLang: 'HI',
    final: true,
    timestamp: Date.now() - 1000 * 54,
  },
  {
    id: 't4',
    speaker: 'A',
    name: 'Priya Sharma',
    lang: 'HI',
    text: 'ठीक है, मैं 50 क्विंटल ₹2,250 के भाव से दे सकती हूं।',
    translated: 'Okay, I can give 50 quintals at the rate of ₹2,250.',
    translatedLang: 'EN',
    final: true,
    timestamp: Date.now() - 1000 * 30,
  },
];

export const sampleAlerts: CallAlert[] = [
  {
    id: 'a1',
    kind: 'factcheck',
    item: 'Steel (China)',
    claimed: 100000,
    marketPrice: 62000,
    currency: 'INR',
    timestamp: Date.now() - 1000 * 50,
  },
  {
    id: 'a2',
    kind: 'sentiment',
    speaker: 'B',
    advice: 'The other party is using pressure tactics. Stay firm on your price.',
    timestamp: Date.now() - 1000 * 44,
  },
];

export const sampleLedger: Ledger = {
  state: 'AWAITING_CONFIRMATION',
  item: 'Wheat',
  quantity: 50,
  price: 2250,
  currency: 'INR',
  confirmedA: true,
  confirmedB: false,
  updatedAt: Date.now() - 1000 * 20,
};
