# Teams Meeting Voice Agent

A real-time, voice-driven AI agent that **joins a Microsoft Teams meeting**, **listens to the live audio**, understands the conversation, and **answers your questions out loud** — like a human participant. It can pull answers from **Azure OpenAI**, **Azure AI Search / Cosmos DB**, the **public web**, and **Microsoft 365 (Graph)**.

> ⚠️ **This is the most advanced class of Teams bot** (an *application-hosted real-time media* bot). Read the requirements below carefully — they are non-negotiable platform constraints, not project choices.

---

## How it works

```mermaid
flowchart LR
    A[Teams Meeting] -- raw PCM audio --> B[Media Bot<br/>Skype.Bots.Media]
    B -- 16kHz PCM --> C[Azure Speech<br/>Speech-to-Text]
    C -- transcript --> D[Assistant<br/>Azure OpenAI + tools]
    D -- tool calls --> E[(Azure AI Search)]
    D -- tool calls --> F[(Web Search)]
    D -- tool calls --> G[(Microsoft Graph)]
    D -- answer text --> H[Azure Speech<br/>Text-to-Speech]
    H -- PCM audio --> B
    B -- speaks back --> A
```

1. The bot is **invited into a meeting** (via Graph `joinMeeting`, or by an app install + join call).
2. `Microsoft.Skype.Bots.Media` delivers **inbound audio frames** to the bot process.
3. Audio is streamed to **Azure Speech** for continuous **speech-to-text**.
4. A **wake word / addressing detector** decides when *you* are talking to the agent (default wake word: **"Hey Agent"**).
5. The transcript + meeting context is sent to **Azure OpenAI** which can call **tools**:
   - `searchAzureAiSearch` — your private/enterprise knowledge
   - `webSearch` — public internet (Bing/your search provider)
   - `queryMicrosoftGraph` — files, mail, calendar, people
6. The text answer is converted to speech with **Azure TTS** and **played back into the meeting**.

---

## Hard requirements (read first)

| Requirement | Why |
|---|---|
| **Windows host** (VM / VM Scale Set / Cloud Service — *not* Linux App Service) | `Microsoft.Skype.Bots.Media` is native Win-x64 code |
| **Public TCP media port + TLS cert** | Media platform needs a directly reachable TLS endpoint (e.g. `media.contoso.com:8445`) |
| **Public HTTPS signaling endpoint** | Graph posts call notifications here |
| **Azure Bot resource with the *Calling* channel enabled** | Required to receive call/meeting webhooks |
| **Entra app with application permissions** `Calls.AccessMedia.All`, `Calls.JoinGroupCall.All` (+ admin consent) | Required to access media and join meetings |
| **.NET 8 SDK** | Build target |

You **cannot** run the media path on a Mac/Linux box or on a basic App Service. Local testing is done on a Windows machine/VM with a **public TLS endpoint** (the project README's *Deploy* section uses a VMSS).

---

## Recommended hosting (you chose "recommend something")

**Azure VM Scale Set (Windows Server 2022)** behind:
- a **public IP + Load Balancer** with two ports open:
  - `443` → signaling (HTTPS, the ASP.NET app)
  - `8445` → media (TCP, the Skype media platform)
- a **TLS certificate** for your domain (e.g. `bot.contoso.com`) installed in `LocalMachine\My`.

This is the Microsoft-recommended topology for production media bots. For a quick proof-of-concept you can use a **single Windows VM** with a public IP and the same two ports.

> Azure Bot Service / Bot Framework SDK **cannot** host the media itself — it only delivers signaling. The media socket must live on a Windows host you control.

---

## Configuration

Copy `src/TeamsMeetingAgent/appsettings.json` and fill in your values (or use environment variables / Key Vault — never commit secrets):

```jsonc
{
  "Bot": {
    "AppId": "<entra-app-client-id>",
    "AppSecret": "<entra-app-client-secret>",   // prefer a certificate or Key Vault
    "TenantId": "<your-tenant-id>",
    "ServiceDnsName": "bot.contoso.com",         // public DNS of this host
    "CertificateThumbprint": "<tls-cert-thumbprint>",
    "InstancePublicPort": 8445,                  // media TCP port
    "CallSignalingPort": 443                     // HTTPS signaling port
  },
  "Speech": {
    "Region": "eastus",
    "Key": "<azure-speech-key>",
    "VoiceName": "en-US-AvaMultilingualNeural",
    "WakeWord": "hey agent"
  },
  "AzureOpenAI": {
    "Endpoint": "https://<your-aoai>.openai.azure.com/",
    "Key": "<aoai-key>",
    "Deployment": "gpt-4o"
  },
  "AzureAISearch": {
    "Endpoint": "https://<your-search>.search.windows.net",
    "Key": "<search-key>",
    "IndexName": "knowledge"
  },
  "WebSearch": {
    "Endpoint": "https://api.bing.microsoft.com/v7.0/search",
    "Key": "<bing-or-search-key>"
  }
}
```

---

## Two ways to run

The product ships as **two projects** so you can prove the agent today and add the meeting later:

| Project | What it is | Where it runs |
|---|---|---|
| **Agent.Core** | The full voice agent on your **mic + speakers**. Streaming, low-latency, barge-in. | Any OS, **no cloud/Teams infra** |
| **Agent.Teams** | The same brain wired into a **live Teams meeting** as a participant. | Windows host + Azure (see requirements) |

### A) Run the local voice agent in ~5 minutes  ✅ do this first

Prerequisites: **.NET 8 SDK** (https://aka.ms/dotnet/download), a working **mic + speakers (use headphones to avoid echo)**, and two keys: **Azure Speech** and **Azure OpenAI**.

1. Open `src/Agent.Core/appsettings.json` and fill in **only** these:
   - `Speech.Region`, `Speech.Key`
   - `AzureOpenAI.Endpoint`, `AzureOpenAI.Key`, `AzureOpenAI.Deployment`
   - (optional) `AzureAISearch.*` and `WebSearch.*` to enable those tools — leave the `<...>` placeholders to disable them.
2. Run it:
   ```powershell
   dotnet run --project src/Agent.Core
   ```
3. When you see "listening", say: **"hey agent, what's the latest news about Mars?"**
   The agent transcribes, thinks, and **talks back** — starting to speak before it finishes thinking (streaming). Talk over it to interrupt (barge-in). Ctrl+C to quit.

### B) Put it into a Teams meeting (Agent.Teams)

Requires the Windows + Azure setup in [Hard requirements](#hard-requirements-read-first). Once your host, certificate, Entra app, and Azure Bot are ready:

```powershell
dotnet run --project src/Agent.Teams
```

Then invite the bot into a meeting:

```http
POST https://bot.contoso.com/joinCall
Content-Type: application/json

{ "joinUrl": "https://teams.microsoft.com/l/meetup-join/..." }
```

It joins the roster as a participant, listens, and answers on **"Hey Agent, ..."**.

---

## Project layout

```
TeamsMeetingAgent/
├─ TeamsMeetingAgent.sln
├─ src/
│  ├─ Agent.Core/                      # cross-platform brain + LOCAL voice agent
│  │  ├─ Program.cs                    # `dotnet run` -> local mic/speaker agent
│  │  ├─ appsettings.json
│  │  ├─ Configuration/                # BotOptions, ServiceRegistration
│  │  ├─ AI/                           # AssistantService (streaming + tools)
│  │  │  └─ Tools/                     # AzureSearchTool, WebSearchTool, GraphTool
│  │  ├─ Media/SpeechService.cs        # Azure STT + TTS (mic / push-stream / speaker)
│  │  └─ Local/LocalVoiceAgent.cs      # mic -> brain -> speaker, wake word, barge-in
│  └─ Agent.Teams/                     # Windows-only Teams meeting bot
│     ├─ Program.cs                    # ASP.NET host (signaling + media)
│     ├─ Bot/                          # BotService, CallHandler, AuthenticationProvider
│     ├─ Controllers/                  # JoinCallController, CallsController
│     └─ Models/JoinCallRequest.cs
└─ appPackage/manifest.json            # Teams app manifest (bot + calling)
```
```

---

## Security notes

- Never commit `AppSecret`, Speech/Search/OpenAI keys. Use **Managed Identity + Key Vault** in production; the `appsettings.json` keys here are placeholders for local dev only.
- The `/api/calls` webhook must **validate** Graph notifications — the SDK's `ProcessNotificationAsync` performs this; do not bypass it.
- Restrict who can call `/joinCall` (e.g. require an auth header / Entra token) so arbitrary callers can't make your bot join meetings.
- Apply least-privilege Graph permissions; `Calls.AccessMedia.All` is highly sensitive (records/streams audio) — get explicit admin consent and inform meeting participants the bot is present and may process audio.
```
To run the bot in a meeting use this 
`pwsh scripts/join-meeting.ps1 "<paste-your-meeting-link>"`

To watch it think (live) run command -> pwsh scripts/watch-bot.ps1