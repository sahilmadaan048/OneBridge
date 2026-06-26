import { useEffect, useRef, useState } from 'react';
import { CallAlert, DashboardMessage, Ledger, SpeakerId, TranscriptLine } from '../types';
import { DashboardClient, DashboardStatus } from '../api/dashboardClient';
import { startMockFeed } from '../api/mockFeed';
import { config } from '../api/config';

export interface LiveCallState {
  transcript: TranscriptLine[];
  alerts: CallAlert[];
  ledger: Ledger | null;
  feedStatus: DashboardStatus | 'mock';
  thinking: boolean;
}

let seq = 0;
const uid = (p: string) => `${p}-${Date.now()}-${seq++}`;

/**
 * Subscribes to the dashboard feed for a live call and normalizes the backend
 * message contract (LLD §8) into UI state. Uses the offline mock feed when
 * `config.useMock` is true, otherwise the resilient DashboardClient WebSocket.
 * Ported from website/src/hooks/useLiveCall.ts so both surfaces normalize the
 * exact same wire shapes (string-or-object payload, qty-or-quantity ledger).
 */
export function useLiveCall(callId: string | undefined, enabled: boolean): LiveCallState {
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [alerts, setAlerts] = useState<CallAlert[]>([]);
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [feedStatus, setFeedStatus] = useState<DashboardStatus | 'mock'>('connecting');
  const lastSpeaker = useRef<SpeakerId | null>(null);

  useEffect(() => {
    if (!enabled) return;

    const handle = (msg: DashboardMessage) => {
      // The backend currently serializes `payload` as a JSON string
      // (DashboardWebSocketHandler#broadcastToDashboard); the mock + LLD §8
      // contract use an object. Accept both so either side can change freely.
      let raw = msg.payload;
      if (typeof raw === 'string') {
        try {
          raw = JSON.parse(raw);
        } catch {
          raw = { text: raw };
        }
      }
      const p = (raw ?? {}) as Record<string, unknown>;
      switch (msg.type) {
        case 'TRANSCRIPT': {
          const speaker = (p.speaker as SpeakerId) ?? 'A';
          lastSpeaker.current = speaker;
          const line: TranscriptLine = {
            id: uid('t'),
            speaker,
            name: (p.name as string) ?? (speaker === 'A' ? 'Speaker A' : 'Speaker B'),
            lang: (p.lang as string) ?? (speaker === 'A' ? 'HI' : 'EN'),
            text: (p.text as string) ?? '',
            translated: p.translated as string | undefined,
            translatedLang: p.translatedLang as string | undefined,
            final: p.final !== false,
            timestamp: Date.now(),
          };
          setTranscript((t) => [...t, line]);
          break;
        }
        case 'TRANSLATION': {
          // Attach a standalone translation to the most recent line.
          setTranscript((t) => {
            if (t.length === 0) return t;
            const next = [...t];
            const last = { ...next[next.length - 1] };
            last.translated = (p.text as string) ?? last.translated;
            last.translatedLang = (p.lang as string) ?? last.translatedLang;
            next[next.length - 1] = last;
            return next;
          });
          break;
        }
        case 'SENTIMENT_ALERT':
          setAlerts((a) => [
            ...a,
            {
              id: uid('s'),
              kind: 'sentiment',
              speaker: (p.speaker as SpeakerId) ?? 'B',
              advice: (p.advice as string) ?? '',
              timestamp: Date.now(),
            },
          ]);
          break;
        case 'FACTCHECK':
          setAlerts((a) => [
            ...a,
            {
              id: uid('f'),
              kind: 'factcheck',
              item: (p.item as string) ?? 'Item',
              claimed: Number(p.claimed ?? 0),
              marketPrice: Number(p.marketPrice ?? 0),
              currency: (p.currency as string) ?? 'INR',
              timestamp: Date.now(),
            },
          ]);
          break;
        case 'LEDGER':
          setLedger({
            state: (p.state as Ledger['state']) ?? 'AWAITING_CONFIRMATION',
            item: (p.item as string) ?? '',
            quantity: Number(p.quantity ?? p.qty ?? 0),
            price: Number(p.price ?? 0),
            currency: (p.currency as string) ?? 'INR',
            confirmedA: Boolean(p.confirmedA),
            confirmedB: Boolean(p.confirmedB),
            updatedAt: Date.now(),
          });
          break;
        default:
          break;
      }
    };

    if (config.useMock) {
      setFeedStatus('mock');
      const stop = startMockFeed(handle);
      return stop;
    }

    const client = new DashboardClient(callId);
    const offMsg = client.onMessage(handle);
    const offStatus = client.onStatus(setFeedStatus);
    client.connect();
    return () => {
      offMsg();
      offStatus();
      client.close();
    };
  }, [callId, enabled]);

  return { transcript, alerts, ledger, feedStatus, thinking: false };
}
