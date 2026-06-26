# OneBridge Mobile ↔ backend-abhijit — Integration

Status + how-to for wiring the Expo app to Abhijit's Spring Boot backend
(`/ws/dashboard` + Call REST API). Mirrors `website/integration-docs/`.

> ⚠️ Per `AGENTS.md`, read the exact Expo v56 docs before changing code here.

---

## Feasibility verdict: ✅ possible

- Backend `/ws/dashboard` is plain WebSocket (`setAllowedOrigins("*")`).
- React Native provides a **global `WebSocket` + `fetch`** — no native module needed.
- `src/types.ts` already mirror the backend contract exactly.
- The website's proven, DOM-free network layer ports almost verbatim.

The only thing blocking **real live-call data** was backend **B6**: previously
`broadcastToDashboard()` was defined but never called, so the feed was silent
during a real call. **B6 is now implemented** (additive broadcasts in
`TranslationEventListener`, see below) — the dashboard feed lights up during a
real call without touching the audio/Twilio/AI pipeline.

---

## Step 1 — DONE ✅ : network-layer foundation

Ported the website's network layer into the mobile app (Expo/RN-adapted). The
existing demo is **untouched** (`EXPO_PUBLIC_USE_MOCK` defaults to `true`).

| File | Purpose |
| --- | --- |
| `src/types.ts` (+`DashboardMessage*`) | WS contract types |
| `src/api/config.ts` | `EXPO_PUBLIC_*` env → ws/api base + `useMock` (no `window.location`) |
| `src/api/dashboardClient.ts` | resilient `/ws/dashboard` client (reconnect + backoff) |
| `src/api/mockFeed.ts` | scripted offline feed emitting the exact contract |
| `src/hooks/useLiveCall.ts` | normalizes `{type,payload}` → transcript/alerts/ledger |
| `.env.example` | env template with LAN-IP guidance |

**Verified:**
- `npx tsc --noEmit` → exit 0 (with the new layer).
- Wire test: a client using the same URL + parse logic as `DashboardClient`
  connected to the website mock backend and received all 8 contract frames
  (`TRANSCRIPT×4, FACTCHECK×1, SENTIMENT_ALERT×1, LEDGER×2`).

**Blockers found & resolved this step:**
- **M0**: `npm install` fails on a peer-dep conflict → use
  `npm install --legacy-peer-deps`.

---

## Mobile-specific gotcha: the `localhost` problem (M2)

Running Expo Go on a **physical phone**, `localhost` = the phone, not your PC.
Point the app at your computer's **LAN IP** (same Wi-Fi):

```ini
# onebridge-mobile/.env
EXPO_PUBLIC_USE_MOCK=false
EXPO_PUBLIC_WS_BASE=ws://192.168.1.20:8080      # your PC LAN IP
EXPO_PUBLIC_API_BASE=http://192.168.1.20:8080
EXPO_PUBLIC_ORG_ID=1
```

Find your IP with `ipconfig` (IPv4 Address). After editing `.env`, fully reload
the app in Expo Go (shake → Reload).

---

## Run

```powershell
cd onebridge-mobile
npm install --legacy-peer-deps
npx expo start            # scan QR in Expo Go

# To test against the bundled mock backend over the wire:
#   1) cd website ; npm run mock        (mock /ws/dashboard on PC :8080)
#   2) set onebridge-mobile/.env -> EXPO_PUBLIC_USE_MOCK=false + LAN IP bases
#   3) reload the app
```

---

## Next steps (not yet done)

- **Step 2** — Wire `app/call/[id].tsx`'s live path to `useLiveCall()`, replacing
  the faked `setTimeout`/`setInterval` reveal of `mockData`. Behavior stays
  identical on mock; flips to live with one env var.
- **Step 3** — Add `src/api/apiClient.ts` (startCall / ask / momPdf) with the
  B4 adapter to Abhijit's `setu/start-browser`, plus mock fallback.
- **Step 4** — End-to-end test on the real backend once B6 (dashboard broadcast)
  lands on Abhijit's side.
