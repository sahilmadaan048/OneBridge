# OneBridge Teams Setup Guide

OneBridge Teams is a meeting side-panel assistant that combines live translation, shared meeting context, and action-focused AI helpers (solution suggestions, notes, cost guidance, risk flags, and Q&A).

```mermaid
flowchart LR
  A[Teams Side Panel UI] --> B[App Backend API]
  A <--> C[Realtime Hub]
  B --> D[Translation Service]
  B --> E[AI Agent Service]
  B --> F[Speech Token Service]
  C <--> G[Meeting Relay Bot]
  G --> H[Live Meeting Audio]
  G --> C
```

## 1. Relevant folders

- `teams\onebridgeprototype\TeamsMeetingAgent\teamsoneBridge-main\public` — Teams panel UI (`index.html`, `app.js`, `translator.js`).
- `teams\onebridgeprototype\TeamsMeetingAgent\teamsoneBridge-main\server` — local Node backend for development.
- `teams\onebridgeprototype\TeamsMeetingAgent\teamsoneBridge-main\api` — managed function backend for hosted deployment.
- `teams\onebridgeprototype\TeamsMeetingAgent\teamsoneBridge-main\manifest` — Teams app manifest and icons.

## 2. Prerequisites

- Node.js 20+
- npm
- A Teams tenant that allows custom app upload
- A reachable meeting relay bot host for live translator mode (required for `/hub`, `/joinCall`, `/speakToMeeting`)

## 3. Local run (fastest)

1. Open terminal:
   `C:\hackathon\OneBridge\teams\onebridgeprototype\TeamsMeetingAgent\teamsoneBridge-main`
2. Install dependencies:
   `npm install`
3. Create env file:
   `Copy-Item server\.env.example server\.env`
4. Update `server\.env` with your values:
   - `PORT=3978`
   - `BOT_HOST=<your-bot-host>`
   - translator / speech / LLM env values as available
5. Start app:
   `npm start`
6. Open:
   `http://localhost:3978`

The local server serves both UI and API routes on one origin.

## 4. Hosted mode (UI + managed API)

Use `public` as frontend and `api` as backend functions. The key server routes are implemented in:

- `api\src\functions\onebridge.js`

Core endpoints:

- `GET /api/health`
- `GET /api/config`
- `GET /api/speech-token`
- `POST /api/translate/session`
- `POST /api/observe`
- `POST /api/translate`
- `POST /api/suggest|notes|email|cost|risk|questions|objection|ask`
- `POST /api/speak-to-meeting`

Configure these runtime variables in hosted settings:

- `BOT_HOST`
- `HUB_TOKEN_SIGNING_KEY` (if hub auth/signing is enabled)
- `FEATURE_STREAMING_TRANSLATION`
- `FEATURE_BOT_NEURAL_AUDIO`
- `FEATURE_LIVE_TRANSCRIPT`
- `TRANSLATOR_KEY`, `TRANSLATOR_REGION`
- `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_KEY`, `AZURE_OPENAI_DEPLOYMENT`
- `SPEECH_REGION`, `SPEECH_KEY`

## 5. Teams packaging and install

1. Update `manifest\manifest.json` with your deployed host values.
2. Ensure `manifest\validDomains` includes:
   - your app host
   - your bot host
3. Build package:
   `npm run package`
4. Upload generated zip (`onebridge.zip`) in Teams custom app upload.

## 6. End-user flow in meeting

1. Open OneBridge in the meeting side panel.
2. Translator section:
   - provide/detect meeting link
   - choose source and target languages
   - pick participant(s) from roster
   - choose mode:
     - **Overlay** (meeting audio + translation)
     - **Private Interpreter** (translation-focused listening)
3. Run agents from dropdown or **Ask OneBridge**:
   - uses accumulated live meeting context
4. Optionally use **Ask & speak** to send an out-loud bot response to the meeting.

## 7. Troubleshooting

- Translator not connecting: verify `BOT_HOST`, bot health, and WSS reachability (`/hub`).
- App shows demo/stub results: missing live runtime keys or incognito mode enabled.
- Roster not loading: meeting link unavailable or bot not joined.
- Private mode mute not working: app permissions or meeting consent not yet applied.
- Side panel appears stale after manifest changes: remove and re-add the app tab in Teams.
