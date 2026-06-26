---
title: Onebridge — Translator + Speaking Bot Integration Architecture
description: Detailed architecture and implementation plan for connecting the Teams meeting media bot to the Onebridge meeting app, adding a per-user private real-time translator, a "Hey Onebridge" voice assistant, and a tenant-safe incognito mode.
author: Onebridge Hackathon Team
ms.date: 2026-06-24
ms.topic: reference
keywords:
  - onebridge
  - microsoft teams
  - media bot
  - real-time translation
  - private interpreter
  - incognito
estimated_reading_time: 30
---

## 1. Overview

This document describes how to connect the **Teams meeting voice bot** (`TeamsMeetingAgent/src/Agent.Teams`, a Windows-hosted application-hosted media bot) to the **Onebridge meeting app** (`teamsoneBridge-main`, a Teams tab + Azure Functions backend) so that the two run as a single product.

The headline feature is a **per-user private real-time translator**: a meeting participant opens a dedicated Translator page in the Onebridge side panel, picks a target language and which speakers to translate, and from then on hears those speakers **only in their chosen language** — the original foreign-language audio is suppressed for that user, and nobody else in the meeting is affected.

This design also covers:

- Gating the **speaking media bot** so it only engages when the translator is active.
- Keeping the existing **text agents** (Suggest, Notes, Email, Cost, Risk, Questions, Objection, Ask Onebridge).
- Adding a **"Hey Onebridge"** spoken question feature.
- A strict **Incognito mode** in which *no* agent persists data or reaches outside the tenant boundary.

### 1.1 Goals

| # | Goal | Acceptance signal |
|---|------|-------------------|
| G1 | Bot and meeting app behave as one product | One manifest, shared identity, one control plane |
| G2 | Translator is a separate page with language + speaker pickers | New route renders picker UI populated from the live roster |
| G3 | Translation is private to the requesting user | Other participants hear nothing; only the requester hears the translated voice |
| G4 | Requester hears the translation, not the original speaker | Original incoming audio is muted for that user during a translated turn |
| G5 | The speaking bot activates only when the translator is used | No translator session ⇒ bot is idle / not joined |
| G6 | "Hey Onebridge" answers spoken questions | Wake word triggers an answer, spoken back privately |
| G7 | Incognito disables all persistence and external egress | No storage writes, no public tools, no third-party calls, no logs of content |

### 1.2 Non-goals

- Replacing Teams' own live captions/translation.
- Translating *every* participant for *everyone* (this is a per-user assistive feature).
- Recording or storing meeting media (prohibited by the Graph Communications Terms of Use and by Incognito).

## 2. Current state (what exists today)

### 2.1 The media bot — `Agent.Teams`

- An **application-hosted media bot** built on `Microsoft.Graph.Communications.Calls.Media`, hosted on a Windows VM (`onebridgebot8670.southeastasia.cloudapp.azure.com`) with signaling on `443` and media on `8445`.
- `BotService.JoinMeetingAsync` joins via a modern (`/meet/<id>?p=`) or classic (`/l/meetup-join/...`) link. A single `AudioSocket` (`Sendrecv`, `Pcm16K`) carries **mixed** meeting audio.
- `CallHandler` pushes inbound PCM to `SpeechService` (Azure Speech STT), keeps a rolling transcript, detects the wake word `"hey agent"`, asks `AssistantService` (Azure OpenAI + Search/Web/Graph tools), and **plays the answer back into the whole meeting** via TTS.
- Invoked today by `scripts/join-meeting.ps1 "<link>"` → `POST https://<host>/joinCall`.

> Key limitation for this project: the bot's TTS today goes to **all** participants, and the inbound audio is **mixed** (not per-speaker). Both facts drive the design below.

### 2.2 The meeting app — `teamsoneBridge-main`

- A Teams **configurable tab** (meeting side panel + personal fallback). Front end in `public/` (`index.html`, `app.js`, `voice.js`, `styles.css`); backend is **Azure Static Web Apps managed functions** in `api/` (parity Express server in `server/`).
- Agents are POST endpoints with a **stub fallback**; `x-onebridge-incognito: true` short-circuits to stubs.
- `voice.js` already runs an **in-browser** voice agent using the **user's microphone** + Azure Speech SDK (token from `/api/speech-token`), with wake words including `"hey onebridge"`. It plays replies in the user's own browser (already private by nature).
- `app.js` exposes `window.onebridge` (`addContext`, `getContext`, `callApi`, …) as the shared client API.

### 2.3 The gap

The browser tab cannot obtain **per-participant** Teams audio (no such browser API), and the media bot cannot deliver audio **privately** to one participant (its TTS is mixed into the meeting). Neither half can satisfy the translator requirement alone. The architecture below splits responsibilities so that together they can.

## 3. Key platform facts that shape the design

These were validated against Microsoft Learn and constrain what is and isn't possible.

| Fact | Source / mechanism | Consequence for us |
|------|--------------------|--------------------|
| Media bots receive **mixed** audio; per-speaker attribution comes from **dominant speaker** events (MSI → participant) | `Microsoft.Skype.Bots.Media` dominant-speaker / participant MSI | We attribute each recognized utterance to the current dominant speaker to decide whether to translate it |
| A bot **may not record or persist** call media | Graph Cloud Communications Terms of Use | Translation is transient; aligns with Incognito "no save" |
| An app can **mute/unmute the meeting user's own incoming audio** | TeamsJS `meeting.toggleIncomingClientAudio()` / `getIncomingClientAudioState()` (RSC `OnlineMeetingParticipant.ToggleIncomingAudio.Chat`) | This is how the requester stops hearing the **original** speaker while hearing our translation |
| An app can read the **roster** and each participant's `aadObjectId` | Get participant API + participant join/leave events (RSC `OnlineMeetingParticipant.Read.Chat`) | Populates the speaker-picker UI and maps MSIs ↔ people |
| The side panel can host **multiple sub-pages/routes** and read meeting context | TeamsJS `app.getContext()`, `pages` | Lets us add a dedicated Translator route |
| Bot TTS is heard by **everyone** | Single mixed media socket | We do **not** use bot TTS for translation; private delivery goes through the tab instead |

## 4. Target architecture

### 4.1 Component diagram

```mermaid
flowchart TB
    subgraph Teams["Microsoft Teams Client (per user)"]
        SP["Onebridge Side Panel<br/>(tab: agents + Ask)"]
        TR["Translator Page<br/>(language + speaker pickers)"]
        TJS["TeamsJS<br/>(roster, toggleIncomingClientAudio)"]
        SPK["User headphones<br/>(private playback)"]
    end

    subgraph SWA["Onebridge App Backend (Static Web App + Functions)"]
        API["/api text agents<br/>(suggest, notes, ask, ...)"]
        TOK["/api/speech-token"]
        SESS["/api/translate/session<br/>(start/stop, prefs)"]
    end

    subgraph BotHost["Media Bot Host (Windows VM)"]
        JOIN["/joinCall + /leaveCall"]
        CALL["CallHandler<br/>STT + dominant-speaker attribution"]
        HUB["Realtime Hub<br/>(SignalR / WebSocket)"]
        XLATE["Translation pipeline<br/>(per user, per speaker)"]
    end

    subgraph Azure["Azure first-party services"]
        STT["Azure Speech STT"]
        TRSL["Azure Translator"]
        TTS["Azure Speech TTS"]
        AOAI["Azure OpenAI"]
    end

    SP -->|fetch JSON| API
    SP --> TJS
    TR --> TJS
    TR -->|start/stop + prefs| SESS
    SESS -->|control| JOIN
    TR <-->|WebSocket: roster, translated text/audio| HUB
    TJS -->|mute original audio| Teams
    HUB --> SPK

    CALL --> STT
    XLATE --> TRSL
    XLATE --> TTS
    CALL --> XLATE
    XLATE --> HUB
    API --> AOAI
    TOK --> STT
```

### 4.2 Plane separation

The system has three planes. Keeping them separate is what makes the privacy guarantees tractable.

| Plane | Owner | Responsibility |
|-------|-------|----------------|
| **Control plane** | Onebridge backend (`/api/translate/session`) | Start/stop a translator session, push user preferences (target language, selected speakers, incognito flag), ask the bot host to join/leave |
| **Media plane** | Bot host (`CallHandler` + translation pipeline) | Receive mixed audio, attribute to dominant speaker, transcribe → translate → synthesize **per subscribed user** |
| **Delivery plane** | Realtime hub → Translator page → headphones; TeamsJS mute | Stream translated **text + audio** to exactly the requesting user; mute that user's original incoming audio |

### 4.3 Why delivery is per-user through the tab (not bot TTS)

Bot TTS is mixed for everyone, so it cannot be private. Instead:

1. The bot produces **translated text** (always) and optionally **translated audio (PCM/Opus)** tagged with the **target user's connection id**.
2. The **Realtime Hub** routes that payload only to that user's Translator page over a WebSocket.
3. The page plays the audio in the **user's own headphones** (private), or synthesizes locally with the Speech SDK if the bot sent text only.
4. Simultaneously the page calls TeamsJS `toggleIncomingClientAudio()` to **mute the meeting's incoming audio for that user** during translated turns, so they hear the translation instead of the original speaker (G4).

This satisfies G3 (private) and G4 (no original) without affecting any other participant.

### 4.4 Technology stack

The product spans two runtimes (a Node-based web app and a .NET media bot) plus a set of Azure first-party services. The table below lists what each layer uses today and what this design adds.

| Layer | Technology | Role | Status |
|-------|------------|------|--------|
| UI (side panel + Translator page) | HTML5, vanilla JavaScript (ES modules), CSS | Render agents, Ask box, voice controls, and the new Translator pickers | Existing + new page |
| Teams integration | `@microsoft/teams-js` v2 (TeamsJS) | Meeting context, theming, roster, `toggleIncomingClientAudio` muting, sub-page routing | Existing + new APIs |
| In-browser speech | `microsoft-cognitiveservices-speech-sdk` (browser bundle) | "Hey Onebridge" STT/TTS in the user's headphones; optional local TTS of translated text | Existing + extended |
| App backend (cloud) | Azure Static Web Apps + managed **Azure Functions v4** (Node 20) | Text agents, `/api/speech-token`, new `/api/translate/session` control plane | Existing + new endpoints |
| App backend (local dev) | Node.js + **Express** | Dev-parity server hosting the same agents and routes | Existing |
| Media bot | **.NET 8** (C#), ASP.NET Core (Kestrel) | Signaling host, join/leave, realtime hub, translation pipeline | Existing + extended |
| Real-time media | `Microsoft.Graph.Communications.Calls.Media` / `Microsoft.Skype.Bots.Media` | Join meeting, mixed-audio socket (`Pcm16K`), dominant-speaker attribution | Existing + extended |
| Bot ⇄ tab channel | **SignalR** (preferred) or raw WebSocket on the bot host | Per-user roster + translated text/audio delivery and preference updates | New |
| Speech-to-text | **Azure AI Speech** (STT, push-stream 16 kHz PCM) | Transcribe meeting audio and the browser mic | Existing + extended |
| Text-to-speech | **Azure AI Speech** (neural voices per language) | Synthesize translated audio and assistant replies | Existing + extended |
| Translation | **Azure AI Translator** (Text API v3.0) | Translate recognized utterances into the target language | Existing (web) + bot-side |
| Reasoning / agents | **Azure OpenAI** (Chat Completions, e.g. `gpt-4o-mini`) + tool calling | Suggest, Notes, Email, Cost, Risk, Questions, Objection, Ask Onebridge | Existing |
| Optional tools | Azure AI Search, Bing/Web Search, Microsoft Graph | Enterprise knowledge, public web, M365 data (disabled in Incognito) | Existing |
| Identity & auth | Microsoft Entra ID app (bot), **Managed Identity**, short-lived Speech/hub tokens, RSC permissions | Bot calling permissions, in-boundary service auth, channel pairing | Existing + new RSC |
| Secrets | **Azure Key Vault** (bot) + Static Web App settings (functions) | Keep keys server-side; never in the client | Existing |
| Hosting (bot) | **Azure Windows VM** (public ILPIP, ports 443 + 8445, TLS cert) | Application-hosted media bot host (cannot run on App Service) | Existing |
| Hosting (app) | **Azure Static Web Apps** (Free tier), `*.azurestaticapps.net` | Serve `public/` + managed functions | Existing |
| Packaging | Teams app manifest + `package.ps1` (`onebridge.zip`) | Sideload/upload to Teams | Existing |
| Tooling | Node.js 20+, .NET 8 SDK, Azure CLI, SWA CLI, Dev Tunnels/ngrok (local) | Build, deploy, and tunnel during development | Existing |

> Guiding principle: prefer **first-party Azure services** invoked from the customer's own tenant/subscription, with **no media persistence** anywhere, so the same stack can satisfy both the live experience and the Incognito guarantees (see §6).

## 5. Feature design

### 5.1 Translator: separate page, pickers, private translation

#### 5.1.1 Navigation

Add a **Translator** button to the main side panel (`index.html`). Clicking it routes to a new page `public/translate.html` (a dedicated tab content URL / sub-page). The page:

1. Calls `microsoftTeams.app.getContext()` to obtain `meeting.id`, `user.id`, `tenant.id`.
2. Opens a WebSocket to the **Realtime Hub** and authenticates (see §7).
3. Receives the **live roster** (display names + ids) from the hub and renders:
   - **Target language** dropdown (e.g., English, Spanish, Hindi, French, Arabic, …).
   - **Translate from** — a checkbox list of participants (multi-select).
   - **Mode**: *Overlay* (play translation over the meeting) or *Private Interpreter* (mute original, recommended — satisfies G4).
   - **Start / Stop** translation.

#### 5.1.2 Starting a session

```mermaid
sequenceDiagram
    participant U as Translator Page
    participant API as /api/translate/session
    participant BOT as Bot Host (/joinCall + Hub)
    participant T as Teams Meeting

    U->>API: POST start { meetingId, joinUrl, targetLang, speakerIds[], mode, incognito }
    API->>BOT: ensure bot joined (idempotent /joinCall)
    BOT->>T: join meeting (if not already)
    BOT-->>API: callId + hubUrl
    API-->>U: { sessionId, hubUrl }
    U->>BOT: WS connect + subscribe { sessionId, targetLang, speakerIds[], mode }
    BOT-->>U: roster snapshot
    Note over U,T: Private Interpreter mode → page mutes incoming audio via TeamsJS
```

#### 5.1.3 The translation turn

```mermaid
sequenceDiagram
    participant T as Teams (mixed audio)
    participant CH as CallHandler
    participant DS as Dominant-speaker map
    participant X as Translate pipeline
    participant H as Realtime Hub
    participant U as Translator Page (headphones)

    T->>CH: PCM frames (mixed)
    CH->>DS: who is dominant now? → participant id
    CH->>CH: STT → utterance + source language
    CH->>X: utterance, speakerId
    alt speakerId ∈ user's selected set AND src≠target
        X->>X: translate(text → targetLang)
        X->>X: synthesize PCM in targetLang (or send text only)
        X->>H: { toUser, speaker, original?, translated, audio? }
        H->>U: deliver (only this user)
        U->>U: duck/mute original (Private mode), play translated audio
    else not selected
        Note over X: ignore (no translation, no delivery)
    end
```

Notes:

- **Speaker selection** uses dominant-speaker attribution. When two selected people talk over each other, the dominant one is translated; this is an accepted approximation for a hackathon. (Advanced option: per-participant *unmixed* audio streams if/when enabled on the media platform.)
- **"Hear only the translation"** is achieved in Private Interpreter mode by muting the user's incoming meeting audio (`toggleIncomingClientAudio`) for the duration of translated speech, then restoring it. Because Teams cannot mute a *single* participant for one listener, we mute *all* incoming audio and rely on the hub to relay non-selected speakers as needed (see §5.1.4).
- **Multiple users** can each run their own session with different languages/speakers simultaneously; the hub keys every payload by connection id, so streams never cross.

#### 5.1.4 Two modes (explicit trade-off)

| Mode | What the user hears | Pros | Cons |
|------|---------------------|------|------|
| **Overlay** (simple) | Original meeting audio **plus** the translated voice over it | One control, no full mute | User hears both the original and the translation |
| **Private Interpreter** (recommended, meets G4) | Meeting incoming audio is **muted**; the page becomes the user's audio source — translated voice for selected speakers, and a relayed pass-through (or live caption) for everyone else | Original foreign voice is not heard | Heavier: the bot must relay non-selected speakers too; small added latency |

Default to **Private Interpreter** to satisfy the explicit requirement that the user "only hear the translated version and not the guy speaking."

### 5.2 Speaking bot activates only when the translator is used (G5)

The media bot is **never** joined for the text agents or for "Hey Onebridge" (those are tab-only / browser-only). The bot is brought into the meeting **only** by a translator session:

- `POST /api/translate/session` (start) → backend issues an **idempotent** `/joinCall` to the bot host. The bot joins (or no-ops if already joined for this meeting).
- Reference counting: the bot tracks how many active translator sessions exist for a meeting. When the **last** session stops (or all sessions disconnect / meeting ends), the backend calls `/leaveCall` and the bot leaves.
- The bot's legacy "speak the answer into the meeting" path is **disabled for translation** (translation is delivered privately, never broadcast). It remains available only if you later want a broadcast "assistant speaks to everyone" feature, which is out of scope here.

### 5.3 "Hey Onebridge" spoken assistant (G6)

Keep this **in the browser** (extends the existing `voice.js`), because browser playback is already private to the user and needs no media bot.

- The user toggles the voice assistant on the main panel. `voice.js` listens on the local mic, and on `"hey onebridge, <question>"` it calls `/api/ask` and speaks the answer back in the user's headphones.
- It also keeps feeding recognized text into `window.onebridge.addContext(...)` so every other agent benefits from the running context.
- This is independent of the translator and of the media bot. (If the translator session is active and the bot is in the meeting, "Hey Onebridge" still runs purely client-side — no conflict.)

### 5.4 Other agents and "Ask anything"

- The dropdown agents (Suggest, Notes, Email, Cost, Risk, Questions, Objection) and the **Ask Onebridge** free-text box stay exactly as they are (`app.js` + `/api/*`).
- They continue to send the shared `context` and the `x-onebridge-incognito` header, so they inherit incognito behavior automatically.

## 6. Incognito mode — no save, no external egress (G7)

Incognito is a **single switch** that propagates to **every** plane. It must be honored by the text agents, the browser voice agent, **and** the media bot/translation pipeline.

### 6.1 Propagation

- **Tab → backend:** the existing `x-onebridge-incognito: true` header on every `/api/*` call.
- **Tab → bot:** the translator session start payload and the WS subscribe message carry `incognito: true`; the bot stores it on the per-session state.
- The flag is **sticky** for the life of a session; turning incognito on/off creates a clean session boundary (old buffers wiped).

### 6.2 Enforcement matrix

| Plane / agent | Normal | Incognito (enforced) |
|---------------|--------|----------------------|
| Text agents (`suggest`, `notes`, `ask`, …) | Azure OpenAI | **Local stub only** — no outbound call (already implemented) |
| Web Search tool | Public internet (Bing) | **Disabled** |
| Microsoft Graph tool | M365 data | **Disabled** |
| Azure AI Search tool | Enterprise index | **Disabled** (treated as external store) |
| Shared meeting context | Kept in client memory | Memory only; **never** written to storage; auto-wiped on stop/close |
| Browser voice agent | STT/TTS via token | Strict incognito → **off** (or on-device only); no transcript retained |
| Media-bot STT/TTS/Translator | Azure Speech + Translator | Strict: **on-device/offline translation only**, else the translator **degrades and warns**; relaxed (in-tenant) variant may still use first-party Azure but persists nothing |
| Telemetry / logs | Activity log, app logs | **No content** logged — only coarse counters (e.g., "session started"); no transcript, no translations |
| Media recording | Never (ToU) | Never (also enforced by ToU) |

> Design choice to make explicit with stakeholders: Azure Speech/Translator/OpenAI are **first-party** services running in *your own* Azure subscription/tenant. If "external" means "outside the customer's tenant boundary," those calls are in-boundary and incognito can keep them while still guaranteeing **zero persistence**. If "external" means "no network egress at all," strict incognito must use **on-device** models (or disable live AI). Ship with **strict = on** by default and a documented relaxed option.

### 6.3 Implementation rules

1. A central `IncognitoPolicy` check wraps **every** outbound integration (OpenAI, Translator, Speech, Search, Web, Graph) and every persistence call. No agent calls a service directly; they call through the policy gate.
2. In incognito, buffers (`_transcript`, session caches) are held in memory with a hard cap and are **zeroed** on session end (`Dispose`).
3. Logging uses a redaction sink: in incognito, content fields are dropped before they reach any logger or `ActivityLog`.
4. The Translator page surfaces an explicit banner: "Incognito: nothing is stored; translation runs in restricted mode."

## 7. Realtime channel (bot ⇄ tab)

The translator needs a low-latency, per-user, bidirectional link between the **Translator page** and the **bot host**.

- **Transport:** SignalR (preferred — managed reconnect, groups, scale) or a raw WebSocket on the bot host (already serves HTTPS on 443). For a hackathon, a WebSocket endpoint on the existing ASP.NET host is the smallest change.
- **Identity / pairing:** the page presents its `meetingId` + `user.id` + a short-lived token minted by `/api/translate/session`. The hub joins the connection to a group keyed by `meetingId`, and tags the connection with `userId` so payloads are addressable.
- **Messages (bot → tab):** `roster`, `translated` (`{ speaker, original?, translated, audioBase64? , lang }`), `status`, `error`.
- **Messages (tab → bot):** `subscribe` (`{ sessionId, targetLang, speakerIds[], mode, incognito }`), `updatePrefs`, `unsubscribe`.
- **Audio format:** 16 kHz/16-bit mono PCM (matches `SpeechService`), base64 or binary frames; the page plays via WebAudio, or the page can request **text-only** and synthesize locally with the Speech SDK to cut bandwidth.

## 8. API and interface changes

### 8.1 New backend endpoints (Onebridge `api/`)

| Endpoint | Method | Body | Purpose |
|----------|--------|------|---------|
| `/api/translate/session` | POST | `{ meetingId, joinUrl, targetLang, speakerIds[], mode, incognito }` | Start a translator session; idempotently joins the bot; returns `{ sessionId, hubUrl, token }` |
| `/api/translate/session` | DELETE | `{ sessionId }` | Stop the session; ref-count down; leave call if last |
| `/api/translate/roster` | GET | `?meetingId=` | (Optional) one-shot roster if not using the hub for it |
| `/api/speech-token` | GET | — | Unchanged (used by browser voice + optional local TTS) |

### 8.2 Bot host endpoints (`Agent.Teams`)

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/joinCall` | POST | Existing; made **idempotent** per meeting; returns `callId` |
| `/leaveCall` | POST | New; leave when no sessions remain |
| `/hub` (WS or SignalR) | — | New realtime hub for roster + translated payloads + prefs |

### 8.3 New/changed bot internals

- **`DominantSpeakerTracker`** — subscribes to dominant-speaker changes, maps MSI → participant (`aadObjectId`, name) using the roster.
- **`TranslationService`** — wraps Azure Translator (text) + `SpeechService` TTS in the target voice; gated by `IncognitoPolicy`.
- **`SessionRegistry`** — per-user sessions: `{ connectionId, userId, targetLang, speakerIds[], mode, incognito }`; ref-counts per meeting.
- **`CallHandler`** changes: on each recognized utterance, attribute speaker, then for each subscribed user whose selection includes that speaker, translate and push to the hub. Remove/disable the broadcast-TTS path for translation.
- **`SpeechService`** changes: support **per-target-language** synthesis (voice per language) and source-language detection (already returns recognized text; add auto-detect language config for STT or detect via Translator's `detectedLanguage`).

### 8.4 Front-end changes (`public/`)

| File | Change |
|------|--------|
| `index.html` | Add a **Translator** button that navigates to `translate.html`; keep agents, Ask, and voice controls |
| `translate.html` (new) | Translator UI: language dropdown, speaker checkbox list, mode toggle, Start/Stop, live translation feed |
| `translate.js` (new) | TeamsJS context, WS to hub, roster render, prefs, audio playback, `toggleIncomingClientAudio` muting |
| `app.js` | Expose helpers if reused; ensure incognito flag is shared with the translator page |
| `voice.js` | Confirm "Hey Onebridge" wake word + privacy; ensure it stays browser-only |
| `staticwebapp.config.json` | Route `translate.html`; CSP allow the hub origin and Speech SDK CDN |
| `manifest.json` | Add RSC permissions (`OnlineMeetingParticipant.Read.Chat`, `OnlineMeetingParticipant.ToggleIncomingAudio.Chat`), add the bot host + hub to `validDomains`, register the configurable tab/sub-page |

## 9. Implementation plan (phased)

### Phase 0 — Foundations (shared identity + manifest)

1. Unify the Teams app **manifest** so the tab and the bot are one app: include the bot id, the tab content URLs, `validDomains` (SWA host + bot host), and RSC permissions for roster + `toggleIncomingClientAudio`.
2. Add an `IncognitoPolicy` gate in both backends; route every external/persistence call through it.

### Phase 1 — Bot becomes controllable + observable

1. Make `/joinCall` idempotent per meeting; add `/leaveCall`; add a `SessionRegistry` with ref-counting.
2. Add the **Realtime Hub** (WebSocket/SignalR) on the bot host; emit a `status` heartbeat.
3. Add `DominantSpeakerTracker` and surface `(utterance, speakerId, sourceLang)` from `CallHandler`.

### Phase 2 — Translation pipeline

1. Add `TranslationService` (Translator + target-voice TTS), gated by incognito.
2. In `CallHandler`, for each subscribed user, translate selected speakers and push `translated` payloads to the hub. Disable broadcast TTS for translation.

### Phase 3 — Translator page (delivery + privacy)

1. Build `translate.html` / `translate.js`: TeamsJS context, hub connection, roster + pickers, Start/Stop.
2. Implement audio playback (WebAudio) and **Private Interpreter** muting via `toggleIncomingClientAudio` with restore-on-silence.
3. Wire `/api/translate/session` start/stop with ref-counted join/leave.

### Phase 4 — "Hey Onebridge" + agents polish

1. Confirm/extend `voice.js` wake-word path and privacy; keep it browser-only.
2. Verify all text agents still send context + incognito header.

### Phase 5 — Incognito hardening + tests

1. Enforce the §6.2 matrix end-to-end; add the Translator incognito banner.
2. Add the redaction logging sink; zero buffers on session end.
3. Test: roster accuracy, speaker selection, private delivery isolation (two users, two languages), mute/restore, ref-counted leave, incognito egress = none.

### Phase 6 — Demo + docs

1. Update READMEs; record the demo script (join → open Translator → pick language + speaker → hear private translation → toggle incognito).

## 10. Data flow summary (end to end)

```mermaid
sequenceDiagram
    participant User as Participant (Teams)
    participant Tab as Onebridge Tab
    participant TP as Translator Page
    participant API as Onebridge Backend
    participant Bot as Media Bot Host
    participant Az as Azure (STT/Translate/TTS)

    User->>Tab: open Onebridge side panel
    User->>TP: click Translator → choose language + speakers + Private mode
    TP->>API: POST /api/translate/session
    API->>Bot: /joinCall (idempotent)
    Bot-->>API: callId, hubUrl
    API-->>TP: sessionId, hubUrl, token
    TP->>Bot: WS subscribe(prefs, incognito)
    Bot-->>TP: roster
    loop while meeting audio flows
        Bot->>Az: STT(mixed) + attribute dominant speaker
        alt speaker selected
            Bot->>Az: translate + TTS(target voice)
            Bot-->>TP: translated text + audio (this user only)
            TP->>User: mute original (TeamsJS) + play translation in headphones
        end
    end
    User->>TP: Stop
    TP->>API: DELETE /api/translate/session
    API->>Bot: /leaveCall (if last session)
```

## 11. Security, privacy, compliance

- **Least privilege:** RSC permissions limited to roster read + incoming-audio toggle; calling permissions (`Calls.AccessMedia.All`, `Calls.JoinGroupCall.All`) stay on the bot only.
- **No recording / no persistence:** media is transient; Incognito additionally guarantees zero storage and no public-internet tools. This matches the Graph Communications Terms of Use, which **prohibit** persisting call media.
- **Participant awareness:** because a bot accesses audio, the meeting must disclose the bot's presence; surface a clear "Onebridge translator is active" indicator.
- **Channel auth:** `/joinCall`, `/leaveCall`, and the hub require a short-lived token minted by the backend (bound to `meetingId` + `userId`); never allow anonymous joins.
- **Secrets:** keys via Managed Identity + Key Vault (bot) and SWA app settings (functions); never in the client. Tokens for Speech are short-lived and minted server-side (already the pattern in `/api/speech-token`).
- **Stream isolation:** every hub payload is addressed by connection id; one user can never receive another user's translation.
- **CSP / domains:** add the hub origin and Speech SDK CDN to CSP and `validDomains`.

## 12. Limitations and open questions

- **Dominant-speaker approximation:** simultaneous speakers are attributed to the dominant one. True per-speaker separation needs unmixed audio streams (advanced media-platform capability) — a future upgrade.
- **Full-mute trade-off:** Teams cannot mute a *single* participant for one listener, so Private Interpreter mutes **all** incoming audio and the bot relays non-selected speakers. Decide whether to relay them as audio pass-through or as live captions.
- **Latency budget:** STT → translate → TTS → WS → playback adds ~1–3 s. Tune end-of-turn silence and consider text-first delivery with local TTS.
- **Incognito + translation:** confirm with stakeholders whether first-party Azure calls count as "external." Strict mode (on-device/offline) is the safe default; document the relaxed option.
- **Scale:** one media call is pinned to one VM; concurrent meetings need multiple instances / a scale set with per-instance public IPs.
- **Licensing & voices:** pick neural voices per target language; verify regional availability.

## 13. File-level change map (quick reference)

| Area | Path | Change |
|------|------|--------|
| Manifest | `teamsoneBridge-main/manifest/manifest.json` | Merge bot + tab; RSC perms; `validDomains`; Translator sub-page |
| Front end | `teamsoneBridge-main/public/index.html` | Add Translator button |
| Front end | `teamsoneBridge-main/public/translate.html` (new) | Translator UI |
| Front end | `teamsoneBridge-main/public/translate.js` (new) | Hub, roster, prefs, playback, `toggleIncomingClientAudio` |
| Front end | `teamsoneBridge-main/public/voice.js` | Confirm "Hey Onebridge" browser-only path |
| Backend | `teamsoneBridge-main/api/src/functions/onebridge.js` | Add `/translate/session` start/stop; incognito gate |
| Backend | `teamsoneBridge-main/api/src/services/*` | `IncognitoPolicy`; bot-host client |
| Bot | `src/Agent.Teams/Controllers/*` | Idempotent `/joinCall`; new `/leaveCall`; hub endpoint |
| Bot | `src/Agent.Teams/Bot/BotService.cs` | Ref-counted join/leave; roster/dominant-speaker wiring |
| Bot | `src/Agent.Teams/Bot/CallHandler.cs` | Attribute speaker; per-user translate; disable broadcast TTS for translation |
| Bot | `src/Agent.Core/Media/SpeechService.cs` | Per-language TTS voice; source-language detection |
| Bot (new) | `src/Agent.Teams/Bot/SessionRegistry.cs`, `TranslationService.cs`, `DominantSpeakerTracker.cs`, `RealtimeHub.cs` | New components from §8.3 |
| Cross-cutting | both backends | `IncognitoPolicy` gate around every external + persistence call |

## 14. Demo script (target)

1. `pwsh scripts/join-meeting.ps1 "<link>"` is no longer needed for the demo — the bot is summoned by the Translator. (Keep it for manual testing.)
2. In the meeting, open **Onebridge** → click **Translator**.
3. Choose **Spanish → English**, select the Spanish-speaking participant, choose **Private Interpreter**, click **Start**.
4. The Spanish speaker talks; you hear **English only**, in your headphones; nobody else is affected.
5. Toggle **Incognito**; confirm the banner and that nothing is logged/stored and tools are restricted.
6. Click the mic, say **"Hey Onebridge, summarize the last five minutes"** — it answers privately.
7. Use **Ask Onebridge** and **Generate Notes** to show the other agents still work.
