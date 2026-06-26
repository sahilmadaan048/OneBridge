# OneBridge Mobile Setup Guide

OneBridge Mobile lets two people talk in different languages on a live bridged call, while the app shows real-time transcript, call insights, and a deal ledger summary in one workflow.

```mermaid
flowchart LR
  A[Mobile App] --> B[Backend API]
  A --> C[Dashboard WebSocket]
  B --> D[Voice Call Stream Handler]
  D --> E[Speech to Text]
  E --> F[Translation and Safety Engine]
  F --> G[Text to Speech]
  G --> D
  F --> C
  B --> H[(Database)]
  B --> I[(Cache)]
```

## 1. What is inside `mobile`

- `mobile-frontend`: Expo React Native app (tabs, call screens, profile settings, live feed UI).
- `mobile-backend`: Java Spring backend (voice webhook endpoints, audio stream processing, real-time dashboard feed, ledger workflow).

## 2. Prerequisites

- Node.js 18+ and npm
- Java 21
- A running MySQL instance
- A running Redis instance
- Expo Go app on your phone (or emulator)

## 3. Backend setup (`mobile\mobile-backend`)

1. Open a terminal in:
   `C:\hackathon\OneBridge\mobile\mobile-backend`
2. Create env file from template:
   `Copy-Item .env.example .env`
3. Fill `.env` with real values for:
   - public host/port
   - database connection
   - cache connection
   - voice + AI pipeline credentials
4. Ensure `src\main\resources\application.properties` can read those env values.
5. Start backend:
   `.\mvnw.cmd spring-boot:run`

Backend endpoints used by the app:

- `POST /api/voice/incoming`
- `GET /api/voice/setu/start-browser?speakerA=...&speakerB=...`
- `WS /api/voice/stream` and `WS /api/voice/stream/{speakerId}`
- `WS /ws/dashboard`

## 4. Frontend setup (`mobile\mobile-frontend`)

1. Open a terminal in:
   `C:\hackathon\OneBridge\mobile\mobile-frontend`
2. Install dependencies:
   `npm install`
3. Create env file from template:
   `Copy-Item .env.example .env`
4. Update `.env`:
   - `EXPO_PUBLIC_USE_MOCK=false` for live backend mode (`true` for demo/mock mode)
   - `EXPO_PUBLIC_API_BASE=http://<your-machine-ip>:8080`
   - `EXPO_PUBLIC_WS_BASE=ws://<your-machine-ip>:8080`
   - `EXPO_PUBLIC_ORG_ID=1`
5. Start app:
   `npm run start`
6. Open on device via Expo QR.

> If testing on a physical phone, do not use `localhost`; use your computer LAN IP.

## 5. End-user flow

1. Open **Profile** and set your phone number, language, persona, and feature toggles.
2. Start a **New bridge call** and enter Speaker A / Speaker B numbers.
3. During the call:
   - **Conversation tab** shows transcript and translations.
   - **Insights tab** shows sentiment/fact-check alerts and ledger updates.
   - **Hey OneBridge** provides in-call assistance.
4. After call, review entries in **History**.

## 6. Quick troubleshooting

- App still shows static demo data: set `EXPO_PUBLIC_USE_MOCK=false` and reload.
- Mobile cannot reach backend: confirm LAN IP, same Wi-Fi, and backend running on `8080`.
- Feed status is not `open`: verify `EXPO_PUBLIC_WS_BASE` and `/ws/dashboard` availability.
- Call start fails: confirm backend env values are complete and `VOXORA_PUBLIC_HOST` is valid.
- Inbound number not accepted: ensure the number is mapped to an organization in backend DB.
