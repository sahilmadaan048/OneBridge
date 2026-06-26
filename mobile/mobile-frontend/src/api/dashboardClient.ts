import { DashboardMessage } from '../types';
import { dashboardUrl } from './config';

type Listener = (msg: DashboardMessage) => void;
type StatusListener = (status: DashboardStatus) => void;

export type DashboardStatus = 'connecting' | 'open' | 'closed' | 'error';

/**
 * Typed client for the backend dashboard feed (`/ws/dashboard`, LLD §8) with
 * automatic reconnect + exponential backoff. Ported from the website's
 * DashboardClient so every surface shares the same resilient contract.
 *
 * Uses the global `WebSocket` which React Native provides natively — no extra
 * dependency or Expo native module is required. Front-ends code defensively
 * against unknown message types (LLD §8 note).
 */
export class DashboardClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<StatusListener>();
  private attempt = 0;
  private closedByUser = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly callId?: string) {}

  connect() {
    this.closedByUser = false;
    this.open();
  }

  private open() {
    this.setStatus('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(dashboardUrl(this.callId));
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.attempt = 0;
      this.setStatus('open');
    };
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data as string) as DashboardMessage;
        if (data && typeof data.type === 'string') {
          this.listeners.forEach((l) => l(data));
        }
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onerror = () => this.setStatus('error');
    ws.onclose = () => {
      this.setStatus('closed');
      if (!this.closedByUser) this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    this.attempt += 1;
    const delay = Math.min(1000 * 2 ** this.attempt, 15000);
    this.reconnectTimer = setTimeout(() => this.open(), delay);
  }

  private setStatus(s: DashboardStatus) {
    this.statusListeners.forEach((l) => l(s));
  }

  onMessage(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onStatus(fn: StatusListener): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  close() {
    this.closedByUser = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }
}
