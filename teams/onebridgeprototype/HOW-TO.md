---
title: Onebridge — How to Run & Launch in a Teams Meeting
description: Step-by-step instructions to configure, run, and launch Onebridge (the Teams meeting web app plus the application-hosted media bot with the private real-time translator) inside a Microsoft Teams meeting.
author: Onebridge Team
ms.date: 2026-06-25
ms.topic: how-to
keywords:
  - onebridge
  - microsoft teams
  - media bot
  - real-time translation
  - setup
estimated_reading_time: 20
---

## 0. What you are launching

Onebridge has **two deployable parts** that work together:

| Part | Folder | Runs on | Purpose |
|------|--------|---------|---------|
| **Web app (panel + agents)** | `TeamsMeetingAgent/teamsoneBridge-main` | Azure Static Web Apps (or local Express) | The Teams side-panel UI: agents (Suggest, Notes, Cost, Risk, Ask…) and the in-panel **Translator** |
| **Media bot** | `TeamsMeetingAgent/src/Agent.Teams` | Windows VM (public `443` + `8445`, TLS cert) | Joins the meeting, transcribes per-speaker audio, streams private translations + neural audio over the realtime hub |

The web app talks to the bot through `/api/translate/session` (to join the meeting) and a WebSocket **hub** on the bot host (for roster, live transcript, translations, and audio).

```mermaid
flowchart LR
    U[Teams meeting side panel] -->|/api/*| SWA[Static Web App + Functions]
    U -->|start/stop| SWA
    SWA -->|/joinCall| BOT[Media bot Windows VM]
    U <-->|WSS /hub| BOT
    BOT --> SP[Azure Speech + Translator]
```

> You can demo the **web app and agents** without the bot (stub mode). The **translator** needs the bot running in a real meeting.

## 1. Prerequisites

| Need | For |
|------|-----|
| [Node.js 20+](https://nodejs.org) | Web app + Functions |
| [.NET 8 SDK](https://aka.ms/dotnet/download) | Media bot |
| [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) | Provisioning / deploy |
| Microsoft Teams account that can **upload custom apps** (or an [M365 dev sandbox](https://developer.microsoft.com/microsoft-365/dev-program)) | Sideloading |
| A **Windows VM** with public `443` + `8445` and a TLS cert (for the bot) | Live translator |
| Entra app with `Calls.AccessMedia.All` + `Calls.JoinGroupCall.All` (admin consent) + an Azure Bot with the **Calling** channel | Media bot signaling/media |
| Azure **Speech** + **Translator** + **OpenAI** resources | Live AI |

> The media bot is an *application-hosted real-time media* bot — it **cannot** run on Linux/App Service. See `TeamsMeetingAgent/README.md` for the hard platform constraints.

## 2. Run the web app

All commands below are run from `TeamsMeetingAgent/teamsoneBridge-main`.

```pwsh
cd TeamsMeetingAgent/teamsoneBridge-main
npm install
```

### 2A. Local (fastest to see the UI)

```pwsh
# optional live AI keys; works in stub mode without them
Copy-Item server/.env.example server/.env   # then edit
npm start
```

Open <http://localhost:3978>. With no keys the agents return demo stubs; the UI is fully clickable. To test inside Teams, expose it over HTTPS:

```pwsh
devtunnel login
devtunnel host -p 3978 --allow-anonymous
# or: ngrok http 3978
```

### 2B. Azure Static Web Apps (recommended)

```pwsh
az login
az group create --name onebridge-rg --location eastus2
az staticwebapp create --name onebridge-swa --resource-group onebridge-rg --location eastus2 --sku Free

cd api; npm install; cd ..
$env:SWA_CLI_DEPLOYMENT_TOKEN = (az staticwebapp secrets list --name onebridge-swa --resource-group onebridge-rg --query "properties.apiKey" -o tsv)
npx -y @azure/static-web-apps-cli deploy ./public --api-location ./api --api-language node --api-version 20 --env production
```

Note the printed host, e.g. `calm-forest-0be32b00f.7.azurestaticapps.net`.

### 2C. App settings (live AI, bot host, feature flags)

Point the web app at the bot and enable live AI. The translator/agent features added in the production roadmap are controlled by `FEATURE_*` settings.

```pwsh
az staticwebapp appsettings set --name onebridge-swa --resource-group onebridge-rg --setting-names `
  "BOT_HOST=onebridgebot8670.southeastasia.cloudapp.azure.com" `
  "HUB_TOKEN_SIGNING_KEY=<long-random-shared-secret>" `
  "FEATURE_STREAMING_TRANSLATION=true" `
  "FEATURE_BOT_NEURAL_AUDIO=true" `
  "FEATURE_LIVE_TRANSCRIPT=true" `
  "TRANSLATOR_KEY=<translator-key>" "TRANSLATOR_REGION=eastus2" `
  "AZURE_OPENAI_ENDPOINT=https://<your-aoai>.openai.azure.com" `
  "AZURE_OPENAI_KEY=<aoai-key>" "AZURE_OPENAI_DEPLOYMENT=gpt-4o-mini" `
  "SPEECH_REGION=eastus2" "SPEECH_RESOURCE_ID=<speech-arm-resource-id>"
```

| Setting | Purpose |
|---------|---------|
| `BOT_HOST` | DNS of the Windows VM hosting the bot (the hub is `wss://<BOT_HOST>/hub`) |
| `HUB_TOKEN_SIGNING_KEY` | Shared secret used to sign hub tokens — **must match** the bot's `Hub:TokenSigningKey` when auth is enforced |
| `FEATURE_STREAMING_TRANSLATION` | Surfaces low-latency streaming translation in the UI |
| `FEATURE_BOT_NEURAL_AUDIO` | UI relies on the bot's neural audio instead of browser TTS |
| `FEATURE_LIVE_TRANSCRIPT` | Live transcript feeds the agents' shared context |
| `SPEECH_REGION` / `SPEECH_RESOURCE_ID` | Mint the browser speech token (`/api/speech-token`) |

> Settings apply to the Functions automatically — no redeploy needed.

## 3. Run the media bot (for the live translator)

All commands from `TeamsMeetingAgent`. The bot reads `src/Agent.Teams/appsettings.json` (use env vars / Key Vault for secrets — never commit them).

### 3A. Configure

Fill in the bot's `appsettings.json` (or override via environment / Key Vault):

```jsonc
{
  "Bot": {
    "AppId": "<entra-app-client-id>",
    "AppSecret": "<entra-app-client-secret>",
    "TenantId": "<tenant-id>",
    "ServiceDnsName": "onebridgebot8670.southeastasia.cloudapp.azure.com",
    "CertificateThumbprint": "<tls-cert-thumbprint>",
    "InstancePublicPort": 8445,
    "CallSignalingPort": 443
  },
  "Speech":     { "Region": "<region>", "Key": "", "ResourceId": "<speech-arm-id>", "VoiceName": "en-US-AvaMultilingualNeural" },
  "Translator": { "Key": "<translator-key>", "Region": "<region>", "Endpoint": "https://api.cognitive.microsofttranslator.com" },
  "Features":   { "StreamingTranslation": true, "BotNeuralAudio": true, "LiveTranscriptToAgents": true, "HubAuth": false },
  "Hub":        { "TokenSigningKey": "", "RequireAuth": false },
  "KeyVault":   { "Uri": "" }
}
```

- Leave `Speech:Key` blank to use **Managed Identity / AAD** (the bot supports it); set `Speech:ResourceId` for AAD token formatting.
- Set `KeyVault:Uri` to load secrets from Key Vault (secret `Speech--Key` → config `Speech:Key`).
- For production, set `Hub:RequireAuth=true` and `Hub:TokenSigningKey` to the **same** value as the web app's `HUB_TOKEN_SIGNING_KEY`.

### 3B. Build & run

```pwsh
dotnet build TeamsMeetingAgent/src/Agent.Teams/Agent.Teams.csproj
dotnet run --project TeamsMeetingAgent/src/Agent.Teams
```

The host listens on `https://<ServiceDnsName>:443` (signaling) and `:8445` (media). Verify it is up:

```pwsh
curl https://<ServiceDnsName>/healthz   # -> { "status": "ok", "activeCalls": 0 }
```

### 3C. Make the bot join a meeting

Either from the web app (the **Start translator** button calls `/api/translate/session` → `/joinCall`), or directly with the helper script (run from the repo root):

```pwsh
pwsh scripts/join-meeting.ps1 "https://teams.microsoft.com/l/meetup-join/..."
```

Watch it work live:

```pwsh
pwsh scripts/watch-bot.ps1
```

## 4. Package and sideload the Teams app

From `TeamsMeetingAgent/teamsoneBridge-main`:

1. **Point the manifest at your host.** In [manifest/manifest.json](TeamsMeetingAgent/teamsoneBridge-main/manifest/manifest.json), set every URL to your Static Web App host (no `https://`), and confirm `validDomains` includes **both** the SWA host and the **bot host** (so the hub WSS connection is allowed). The two RSC permissions needed by the translator are already declared:
   - `OnlineMeetingParticipant.Read.Chat` (roster)
   - `OnlineMeetingParticipant.ToggleIncomingAudio.Chat` (Private Interpreter mute)
2. **Build the package** (creates `onebridge.zip`):
   ```pwsh
   npm run package
   ```
3. **Upload it:** Teams → **Apps → Manage your apps → Upload a custom app** → select `onebridge.zip`.

## 5. Launch in a meeting

1. Start (or join) a Teams meeting.
2. Click **Apps** in the meeting → add **Onebridge**. The side panel opens.
   - If it appears blank, remove the app (Manage your apps → delete), re-upload, and start a fresh meeting — the side panel caches aggressively.
3. **Agents:** Onebridge listens to the meeting and builds context from what others say. Pick an agent (Suggest, Notes, Cost, Risk, Questions, Objection) and click **Run**, or type into **Ask Onebridge**. The manual textarea under *Advanced* is only an override.
4. **Translator (private):**
   - In the **Translator** section, confirm/paste the **meeting link** (it auto-detects when permitted).
   - Pick **Translate into** (your language) and optionally **Speaking language**.
   - Click **Start translator** → the bot joins, the roster loads → tick the speakers you want to hear in your language.
   - Choose a mode:
     - **Overlay** (default) — keep the meeting audio, hear the translation over it (no one else is affected).
     - **Private Interpreter** — mutes your incoming meeting audio so you hear only the translation; non-selected speakers are relayed as live transcript.
   - Translated text appears live (partials firm up into finals) and plays privately in your headphones. Click **Stop** to end and unmute.

## 6. Verify it works

- `GET https://<SWA-host>/api/health` → `{ "status": "ok" }`
- `GET https://<SWA-host>/api/config` → `{ "flags": { "streamingTranslation": true, ... } }`
- `GET https://<bot-host>/healthz` → `{ "status": "ok", "activeCalls": N }`
- In a meeting: someone speaks → transcript lines appear → translated audio plays for selected speakers → running an agent reflects what was said.

## 7. Enabling production hardening (optional)

| Goal | Web app | Bot |
|------|---------|-----|
| **Enforce hub auth** | set `HUB_TOKEN_SIGNING_KEY` | set `Hub:TokenSigningKey` (same value) and `Hub:RequireAuth=true`, `Features:HubAuth=true` |
| **Secrets in Key Vault** | SWA settings already server-side | set `KeyVault:Uri` and grant the VM's Managed Identity `get` on secrets |
| **Latency telemetry** | — | scrape the `Onebridge` meter (OpenTelemetry → Azure Monitor) |
| **Co-locate for latency** | — | put Speech + Translator in the **bot's region** |

## 8. Troubleshooting

| Symptom | Fix |
|---------|-----|
| Side panel blank | Remove + re-upload the app; start a fresh meeting |
| Translator stuck on "reconnecting" | Bot host unreachable — check `/healthz`, ports `443`/`8445`, TLS cert, and `validDomains` includes the bot host |
| "Couldn't mute meeting audio" | RSC not granted — remove and re-add Onebridge to the meeting to consent |
| Agents return "demo" badge | Live AI keys missing — set `TRANSLATOR_KEY`, `AZURE_OPENAI_*` in SWA settings |
| Hub connects but 401 | `Hub:RequireAuth=true` but the signing keys don't match — align `HUB_TOKEN_SIGNING_KEY` ↔ `Hub:TokenSigningKey` |
| No translated audio, only text | `Features:BotNeuralAudio`/`FEATURE_BOT_NEURAL_AUDIO` off, or Speech not configured on the bot |

After any manifest/host change, **remove and re-add** the tab in the meeting — re-uploading the package does not reconfigure an already-added tab.
