---
title: Microsoft Onebridge – Low-Level Design (LLD)
description: Detailed low-level design for the Onebridge Teams meeting side panel prototype, covering architecture, components, data flow, APIs, and implementation plan.
author: Onebridge Hackathon Team
ms.date: 2026-06-23
ms.topic: reference
keywords:
  - onebridge
  - microsoft teams
  - meeting side panel
  - azure openai
  - azure translator
estimated_reading_time: 15
---

## 1. Overview

Onebridge is an AI meeting assistant that renders inside a Microsoft Teams meeting side panel. This document translates the goals in [idea.md](idea.md) into an implementable low-level design for a hackathon-grade proof of concept.

The prototype delivers four visible capabilities:

1. Live translation (simulated input).
2. Azure solution suggestions.
3. Auto-generated meeting notes and action items.
4. Incognito mode (conceptual privacy toggle).

The guiding constraint is speed: ship a believable demo tonight with a clean fallback path. No bots, no Graph media APIs, no SSO.

### 1.1 Scope

| In scope                                   | Out of scope                          |
|--------------------------------------------|---------------------------------------|
| Teams meeting side panel tab (configurable) | Real-time audio capture               |
| Personal tab fallback                      | Graph Communications / media bots     |
| Static web UI (HTML/JS or React)           | Full SSO / Entra auth flows           |
| Thin backend proxy to Azure services       | Live transcript APIs                  |
| Simulated speech input                     | Multi-user sync / Live Share          |
| Stubbed responses when keys unavailable    | Teams Store publishing                |

### 1.2 Success Criteria

* App loads inside a Teams meeting side panel over HTTPS.
* Each of the four features produces a visible result within a few seconds.
* A scripted demo runs end to end without manual code changes.
* Fallback to a personal tab works if meeting scope misbehaves.

## 2. Architecture

### 2.1 High-Level Component Diagram

```mermaid
flowchart LR
    subgraph Teams["Microsoft Teams Client"]
        SP["Meeting Side Panel\n(Configurable Tab)"]
        CFG["Tab Config Page"]
    end

    subgraph Frontend["Onebridge Web UI (HTTPS)"]
        UI["index.html + app.js"]
        SDK["@microsoft/teams-js"]
    end

    subgraph Backend["Onebridge Backend Proxy"]
        API["/api routes"]
        TR["Translate handler"]
        AI["Suggest / Notes handler"]
        STUB["Stub fallback layer"]
    end

    subgraph Azure["Azure Services"]
        TRA["Azure Translator"]
        AOAI["Azure OpenAI (GPT-4o)"]
    end

    SP --> UI
    CFG --> SDK
    UI --> SDK
    UI -->|fetch JSON| API
    API --> TR --> TRA
    API --> AI --> AOAI
    TR --> STUB
    AI --> STUB
```

### 2.2 Hosting Topology

| Layer    | Local (fastest)                 | Cloud (optional)                  |
|----------|---------------------------------|-----------------------------------|
| Frontend | Static files served by backend  | Azure Static Web App / GitHub Pages |
| Backend  | Node/Express on localhost       | Azure Functions / App Service     |
| Tunnel   | Azure Dev Tunnels or ngrok      | Native HTTPS endpoint             |

A single tunnel exposing one origin that serves both the UI and `/api` avoids CORS and domain-allowlist friction inside Teams.

### 2.3 Technology Choices

| Concern        | Choice                          | Rationale                                  |
|----------------|---------------------------------|--------------------------------------------|
| UI             | Vanilla HTML + JS (React optional) | Zero build step; fastest to demo        |
| Teams bridge   | `@microsoft/teams-js` v2        | Required for meeting context and theming   |
| Backend        | Node.js + Express               | Minimal boilerplate, easy key handling     |
| Translation    | Azure Translator Text API       | Simple REST, low setup                     |
| Reasoning      | Azure OpenAI Chat Completions   | Drives suggestions and notes               |
| Config         | `.env` file                     | Keep keys server-side only                 |

## 3. Frontend Design

### 3.1 File Layout

The prototype ships two backends from one codebase: **Azure Static Web Apps managed functions** (`api/`, the deployed target) and a **local Express server** (`server/`, for local dev). Both share the same UI in `public/` and the same agent/stub logic.

```text
onebridgeprototype/
├── public/
│   ├── index.html        # Main UI: agent buttons, Ask box, context log
│   ├── config.html       # Tab configuration page
│   ├── app.js            # UI logic, meeting context, markdown, copy, spinners
│   ├── styles.css        # Teams-aligned styling
│   └── staticwebapp.config.json  # SWA routing/runtime
├── api/                  # SWA managed Azure Functions (deployed)
│   ├── host.json
│   ├── package.json      # @azure/functions v4
│   └── src/
│       ├── functions/onebridge.js  # all routes (generic register helper)
│       └── services/     # translator.js, openai.js, stubs.js
├── server/               # Local Express server (dev parity)
│   ├── server.js         # static + /api routes (generic register helper)
│   ├── services/         # translator.js, openai.js, stubs.js
│   └── .env              # Keys (gitignored)
├── manifest/
│   ├── manifest.json     # Teams app manifest
│   ├── color.png         # 192x192 icon
│   └── outline.png       # 32x32 icon
└── LLD.md
```

> [!NOTE]
> Deployed as Azure Static Web Apps (free tier) at a `*.azurestaticapps.net` host, backed by managed Azure Functions (Node 20). Live AI uses Azure Translator (F0) and Azure OpenAI `gpt-4o-mini`. App Service was not used because the subscription had zero App Service compute quota.

### 3.2 UI Layout (Side Panel)

```text
┌─────────────────────────────┐
│  Microsoft Onebridge        │  header + incognito toggle
├─────────────────────────────┤
│  [ Simulated speech input ]  │  textarea
│                              │
│  [Translate] [Suggest]       │  action buttons
│  [Generate Notes]            │
├─────────────────────────────┤
│  Output panel                │  results render here
│  - status / spinner          │
│  - formatted response        │
└─────────────────────────────┘
```

### 3.3 Teams SDK Initialization

```javascript
import { app } from "@microsoft/teams-js";

await app.initialize();
const context = await app.getContext();
// context.meeting.id confirms meeting scope
// context.app.theme drives light/dark styling
```

The tab configuration page (`config.html`) sets the content URL and calls `pages.config.setValidityState(true)` then `pages.config.setConfig({ contentUrl, entityId })` so Teams can save the meeting tab.

### 3.4 Client State

| State key       | Type    | Purpose                                  |
|-----------------|---------|------------------------------------------|
| `incognito`     | boolean | Disables external calls; forces stubs    |
| `lastInput`     | string  | Latest simulated speech text             |
| `lastResult`    | object  | Cached response for re-render            |
| `busy`          | boolean | Disables buttons during requests         |

When `incognito` is true, the client sends `x-onebridge-incognito: true`; the backend short-circuits to the stub layer and skips any outbound Azure calls.

## 4. Backend Design

### 4.1 API Contract

All POST endpoints accept an optional `context` string (accumulated meeting transcript) and the optional header `x-onebridge-incognito: true`. The LLM-backed agents always respond in English.

| Endpoint         | Method | Request body                               | Response body                                            |
|------------------|--------|--------------------------------------------|----------------------------------------------------------|
| `/api/health`    | GET    | —                                          | `{ "status": "ok" }`                                     |
| `/api/translate` | POST   | `{ "text": string, "to": "en" }`           | `{ "translated": string, "from": string }`               |
| `/api/suggest`   | POST   | `{ "text", "context"? }`                    | `{ "summary": string, "services": string[] }`            |
| `/api/notes`     | POST   | `{ "text", "context"? }`                    | `{ "summary": string[], "actions": string[] }`           |
| `/api/email`     | POST   | `{ "text", "context"? }`                    | `{ "subject": string, "body": string }`                  |
| `/api/cost`      | POST   | `{ "text", "context"? }`                    | `{ "total", "items": [{service,estimate}], "assumptions": string[] }` |
| `/api/risk`      | POST   | `{ "text", "context"? }`                    | `{ "flags": [{ "type", "detail", "severity" }] }`        |
| `/api/questions` | POST   | `{ "text", "context"? }`                    | `{ "questions": string[] }`                              |
| `/api/objection` | POST   | `{ "text", "context"? }`                    | `{ "response": string, "talkingPoint": string }`         |
| `/api/ask`       | POST   | `{ "text", "context"? }`                    | `{ "answer": string }`                                   |

### 4.1.1 Agent Catalog

| Agent              | Endpoint     | Backed by        | Purpose                                            |
|--------------------|--------------|------------------|----------------------------------------------------|
| Translator         | `/translate` | Azure Translator | Translate client speech to English                 |
| Solution Architect | `/suggest`   | Azure OpenAI     | Propose a concise Azure architecture               |
| Scribe             | `/notes`     | Azure OpenAI     | Summary + action items                             |
| Email Drafter      | `/email`     | Azure OpenAI     | Follow-up recap email (subject + body)             |
| Cost Estimator     | `/cost`      | Azure OpenAI     | Ballpark monthly Azure cost                        |
| Risk Flagger       | `/risk`      | Azure OpenAI     | PII / residency / compliance flags with severity   |
| Question Suggester | `/questions` | Azure OpenAI     | Smart discovery questions                          |
| Objection Handler  | `/objection` | Azure OpenAI     | Confident response + talking point                 |
| Ask Onebridge      | `/ask`       | Azure OpenAI     | Free-text copilot over the meeting context         |

Shared meeting context: the client maintains a running transcript (translated client speech, inputs, and questions). Each agent call sends this `context`, so every agent reasons over the whole conversation rather than a single input.

### 4.2 Request Flow

```mermaid
sequenceDiagram
    participant UI as Onebridge UI
    participant API as Express /api
    participant SVC as Azure Service
    participant STUB as Stub Layer

    UI->>API: POST /api/translate { text }
    alt incognito header set OR key missing
        API->>STUB: getStub("translate", text)
        STUB-->>API: canned result
    else live mode
        API->>SVC: REST call with key
        SVC-->>API: result
        API->>STUB: on error fallback
    end
    API-->>UI: JSON result
```

### 4.3 Service Modules

Translator service (`services/translator.js`):

* Endpoint: `https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=en`
* Headers: `Ocp-Apim-Subscription-Key`, `Ocp-Apim-Subscription-Region`, `Content-Type: application/json`
* Body: `[{ "Text": text }]`
* Returns: `translations[0].text` and detected `from` language.

OpenAI service (`services/openai.js`):

* Uses Azure OpenAI Chat Completions deployment (for example `gpt-4o`).
* System prompt frames Onebridge as a meeting assistant.
* `suggest` asks for a short architecture recommendation and a list of Azure services.
* `notes` asks for summary bullets and action items, returned as JSON.

Stub layer (`services/stubs.js`):

* Provides deterministic canned responses keyed by feature.
* Used when keys are absent, when incognito is on, or when a live call throws.
* Guarantees the demo never fails on stage.

### 4.4 Prompt Templates

Suggest prompt:

```text
System: You are Onebridge, an AI meeting assistant for Microsoft consultants.
Given a client requirement, propose a concise Azure architecture.
Return JSON: { "summary": string, "services": string[] }.

User: <lastInput>
```

Notes prompt:

```text
System: You are Onebridge. Summarize the meeting input into decisions and
action items. Return JSON: { "summary": string[], "actions": string[] }.

User: <lastInput>
```

### 4.5 Configuration

```text
PORT=3978
TRANSLATOR_KEY=<key>
TRANSLATOR_REGION=<region>
AZURE_OPENAI_ENDPOINT=https://<resource>.openai.azure.com
AZURE_OPENAI_KEY=<key>
AZURE_OPENAI_DEPLOYMENT=gpt-4o
```

Missing values do not crash the server; the corresponding handler falls back to stubs and logs a warning.

## 5. Teams App Manifest

### 5.1 Key Manifest Fields

| Field                         | Value / Purpose                                  |
|-------------------------------|--------------------------------------------------|
| `manifestVersion`             | `1.16` or later                                  |
| `id`                          | GUID for the app                                 |
| `name.short`                  | `Onebridge`                                       |
| `developer.*`                 | Minimal developer info (name, URLs)              |
| `configurableTabs[0].configurationUrl` | `https://<host>/config.html`            |
| `configurableTabs[0].scopes`  | `["groupChat", "team", "meetingSidePanel"]` (meeting via groupChat scope) |
| `configurableTabs[0].context` | `["meetingSidePanel", "meetingChatTab"]`         |
| `staticTabs` (fallback)       | Personal tab pointing to `index.html`            |
| `validDomains`                | Hosting domain (for example `*.devtunnels.ms`)   |
| `permissions`                 | `["identity"]` only; no Graph, no bot            |

### 5.2 Meeting vs Personal Scope

* Meeting side panel uses a configurable tab with the `meetingSidePanel` context.
* The personal tab is a separate `staticTabs` entry for the fallback demo from the Teams left rail.
* Both point at the same UI so behavior is identical; only the entry point differs.

## 6. Feature-Level Design

### 6.1 Live Translation (Simulated)

1. User pastes Spanish/French text into the input box.
2. Click `Translate` posts to `/api/translate`.
3. Backend calls Azure Translator (or stub) and returns English.
4. Output panel shows original language tag and translated text.

### 6.2 Solution Suggestions

1. User enters a requirement (or reuses last input).
2. Click `Suggest` posts to `/api/suggest`.
3. Backend prompts Azure OpenAI for a summary plus service list.
4. UI renders the summary and services as a bullet list.

### 6.3 Meeting Notes / Ledger

1. Click `Generate Notes` posts to `/api/notes`.
2. Backend returns summary bullets and action items.
3. UI renders two sections: Summary and Action Items.

### 6.4 Incognito Mode

1. Toggle flips client `incognito` state.
2. All requests include `x-onebridge-incognito: true`.
3. Backend skips outbound Azure calls and serves stubs.
4. UI shows a privacy badge; verbal narration explains tenant-boundary intent.

## 7. Error Handling and Resilience

| Failure                       | Handling                                         |
|-------------------------------|--------------------------------------------------|
| Missing API key               | Stub response; warning logged                    |
| Azure call timeout/error      | Catch, fall back to stub, return 200             |
| Teams SDK init fails          | UI still renders; shows "running standalone"     |
| Invalid manifest domain       | Documented checklist in Section 9                |
| Network blocked by tenant     | Incognito/stub path keeps demo alive             |

Principle: the UI must always render something useful. No user action should produce an unhandled error on stage.

## 8. Security Notes (POC-Appropriate)

* API keys live only in the backend `.env`; never shipped to the client.
* `.env` is gitignored.
* No user secrets, no PII storage, no persistence layer.
* Outbound calls limited to Azure Translator and Azure OpenAI endpoints.
* Incognito mode demonstrates the data-boundary concept without real enforcement (clearly stated as conceptual).

> [!NOTE]
> This is a proof of concept. Production hardening (SSO, Entra auth, secret management via Key Vault, rate limiting) is explicitly out of scope and should be called out as future work.

## 9. Build and Run Plan

### 9.1 Local Bring-Up

```bash
cd server
npm init -y
npm install express node-fetch dotenv
# add keys to server/.env
node server.js
```

### 9.2 Expose Over HTTPS

```bash
# Azure Dev Tunnels
devtunnel host -p 3978 --allow-anonymous
# or ngrok
ngrok http 3978
```

Copy the public HTTPS URL into `manifest.json` (`configurationUrl`, `validDomains`).

### 9.3 Package and Sideload

1. Zip `manifest.json`, `color.png`, `outline.png` into `onebridge.zip`.
2. Teams → Apps → Manage your apps → Upload a custom app.
3. Start a meeting → Apps → add Onebridge → side panel opens.

### 9.4 Verification Checklist

* [ ] `/api/health` returns ok through the tunnel URL.
* [ ] UI loads in a browser over HTTPS.
* [ ] Each button returns a result (live or stub).
* [ ] Incognito toggle forces stub responses.
* [ ] App appears in Teams and renders in the side panel.
* [ ] Personal tab fallback loads the same UI.

## 10. Execution Timeline

| Window      | Task                                                      |
|-------------|-----------------------------------------------------------|
| Hour 0–0.5  | Scaffold repo, UI skeleton, gather Azure keys and tunnel  |
| Hour 0.5–1.5| Build UI, wire translate + suggest, test in browser       |
| Hour 1.5–2.0| Create Teams app, add meeting tab, sideload               |
| Hour 2.0–2.5| Test inside meeting, fix domain/manifest, set fallback    |
| Hour 2.5–3.0| Polish copy, prepare scripted inputs, rehearse demo       |

## 11. Demo Flow Mapping

| Demo beat            | Component exercised                  |
|----------------------|--------------------------------------|
| Context framing      | Side panel loads in meeting          |
| Translation          | `/api/translate` + output panel      |
| Solution intelligence| `/api/suggest` + Azure OpenAI        |
| Meeting notes        | `/api/notes` + summary/actions render |
| Privacy              | Incognito toggle + stub path         |
| Close                | Recap value proposition              |

## 12. Future Work (Post-Hackathon)

* Real transcript ingestion via supported Teams APIs.
* Entra ID SSO and per-tenant data isolation.
* Persistent meeting ledger storage.
* Enforced incognito boundary with policy controls.
* Azure Static Web App + Functions production deployment with Key Vault secrets.
