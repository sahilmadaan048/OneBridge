/**
 * Runtime configuration for the OneBridge mobile app.
 *
 * Values come from Expo public env vars (EXPO_PUBLIC_*) loaded from `.env`
 * (see .env.example). Each var MUST be referenced as a static
 * `process.env.EXPO_PUBLIC_x` property so the Expo CLI can inline it
 * (https://docs.expo.dev/guides/environment-variables/).
 *
 * Defaults keep the app fully demoable offline (mock feed, no backend).
 *
 * NOTE (mobile vs website): React Native has no `window.location`, so unlike the
 * website we cannot derive a WS URL from the page origin. When running on a
 * physical phone via Expo Go, `localhost` points at the PHONE, not your PC — set
 * EXPO_PUBLIC_WS_BASE to your computer's LAN IP, e.g. ws://192.168.1.20:8080.
 */

const useMockEnv = process.env.EXPO_PUBLIC_USE_MOCK;

export const config = {
  /** When true, the app serves built-in mock data instead of calling the backend. */
  useMock: useMockEnv === undefined ? true : useMockEnv !== 'false',

  /** REST API base, e.g. http://192.168.1.20:8080. Blank only valid in mock mode. */
  apiBase: process.env.EXPO_PUBLIC_API_BASE ?? '',

  /** Dashboard WebSocket base, e.g. ws://192.168.1.20:8080. Blank only valid in mock mode. */
  wsBase: process.env.EXPO_PUBLIC_WS_BASE ?? '',

  /** Multi-tenant org id the dashboard feed is bucketed under (backend default 1). */
  orgId: Number(process.env.EXPO_PUBLIC_ORG_ID ?? '1'),
};

/** Resolve the dashboard WebSocket URL for a given call. */
export function dashboardUrl(callId?: string): string {
  const base = config.wsBase.replace(/\/$/, '');
  if (!base) {
    // In mock mode this is never called; warn loudly if it is hit live.
    console.warn(
      '[OneBridge] EXPO_PUBLIC_WS_BASE is empty. Set it to your PC LAN IP ' +
        '(e.g. ws://192.168.1.20:8080) when EXPO_PUBLIC_USE_MOCK=false.'
    );
  }
  const q = callId ? `?call=${encodeURIComponent(callId)}` : '';
  return `${base}/ws/dashboard${q}`;
}

/** Resolve a REST API URL. */
export function apiUrl(path: string): string {
  const base = config.apiBase.replace(/\/$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}
