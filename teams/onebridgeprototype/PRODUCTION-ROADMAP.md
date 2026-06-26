---
title: Onebridge — Production Hardening & Latency Roadmap
description: A grounded analysis of the current Onebridge prototype (Teams meeting app + application-hosted media bot + per-user real-time translator) and a prioritized plan to take it from a working baseline to a production-grade, low-latency product with a tightly integrated user experience.
author: Onebridge Team
ms.date: 2026-06-25
ms.topic: reference
keywords:
  - onebridge
  - microsoft teams
  - real-time translation
  - latency
  - media bot
  - production hardening
estimated_reading_time: 25
---

## 1. Why this document exists

The prototype works: a Teams meeting side panel app talks to an application-hosted media bot, the bot transcribes per-speaker meeting audio, translates it, and streams a private translation to each subscribed user. But two things hold it back from being a product:

1. **The translator is laggy.** The end-to-end path (speech → final transcript → translate → WebSocket → browser speech) adds seconds of delay, so the translation arrives long after the speaker finished.
2. **Features feel bolted on, not integrated.** The translator lives on a separate page, disconnected from the text agents and shared meeting context; private mode mutes *everyone*; delivery uses the browser's robotic `speechSynthesis`; there is no live transcript, no metrics, and no graceful recovery.

This document captures the **core idea**, an honest **read of the current code**, the **root causes of latency and UX friction**, and a **phased plan** to fix them. Everything below is grounded in the actual files in this repository, not the aspirational design docs.

## 2. The core idea (what we are really building)

> Onebridge turns a Teams meeting into an intelligent, multilingual workspace. Each participant gets a private AI layer over the live conversation: they hear selected speakers in their own language, ask questions, and get notes/suggestions/cost/risk analysis — without anyone else being affected and without meeting media ever being stored.

The product has three pillars:

| Pillar | What it does | Where it lives today |
|--------|--------------|----------------------|
| **Private real-time translator** | Hear chosen speakers in your language, privately, in near real time | Media bot (`Agent.Teams`) + `translate.html`/`translate.js` |
| **Meeting copilot (text agents)** | Suggest, Notes, Email, Cost, Risk, Questions, Objection, Ask Onebridge | `public/index.html` + `api/` Functions |
| **Privacy guarantee (Incognito)** | No persistence, no egress outside the tenant boundary | `x-onebridge-incognito` header + session flags |

The differentiator is **per-user privacy over live audio** — something Teams' own captions cannot do per-listener. Everything in the roadmap protects that differentiator while making it fast and cohesive.

### 2.1 Product direction update — live speech drives the agents

The standalone **Spanish translation demo in the normal bot is no longer a goal.** Pasting simulated Spanish text into a box and clicking *Translate* was a hackathon shortcut; it is not the product. The real product is:

> The agents act on **what the other participants actually say in the meeting**. The bot transcribes live speech into the shared meeting context, and that live context becomes the input the agents reason over — instead of hand-pasted sample text.

Two things stay deliberately **manual** for now (nothing is automated yet):

1. **The user still picks the agent.** Exactly like today, a person chooses *Suggest*, *Notes*, *Email*, *Cost*, *Risk*, *Questions*, *Objection*, or *Ask Onebridge*. We are **not** auto-firing agents based on the conversation in this iteration.
2. **The user still triggers the run.** The agent executes on demand against the current live transcript; it does not run on its own.

What changes versus the baseline:

| Aspect | Baseline (today) | New direction |
|--------|------------------|---------------|
| Agent input | Pasted "simulated client speech" textarea | **Live transcript** captured by the bot from what others say |
| Translation demo | Manual Spanish → English in the normal bot | **Dropped** as a standalone demo; translation stays only as the private per-user translator pillar |
| Agent selection | Manual (dropdown) | **Still manual** — unchanged |
| Triggering | Manual button | **Still manual** — no auto-execution yet |
| Meeting context | Manually typed/accumulated | **Fed automatically** from live STT |

The wiring already mostly exists: the bot's `CallHandler` produces per-speaker recognized text, and `window.onebridge.addContext(...)` accumulates shared context for the agents. The work is to **route the bot's live recognized utterances into that shared context** so a chosen agent runs against the real conversation, and to **retire the simulated-speech textarea** as the primary input (keep it only as an optional manual override / offline fallback).

> Explicitly out of scope for this iteration: automatically deciding *which* agent to run based on what was said (e.g. auto-flagging a risk when compliance is mentioned). That conversation-driven auto-routing is a later phase; for now the human stays in the loop on both selection and execution.

## 3. Current architecture, as built

```mermaid
flowchart TB
    subgraph Teams["Teams client (per user)"]
        IDX["index.html + app.js<br/>(text agents, Ask, voice)"]
        TR["translate.html + translate.js<br/>(language + speaker pickers)"]
    end
    subgraph SWA["Static Web App + Functions (api/)"]
        AG["/api/* text agents"]
        SESS["/api/translate/session"]
        TOK["/api/speech-token"]
    end
    subgraph BOT["Media bot (Windows VM, .NET 8)"]
        JOIN["BotService.JoinMeetingAsync<br/>(unmixed audio, Recvonly)"]
        CH["CallHandler<br/>(per-MSI pipelines)"]
        SS["SpeechService (Azure STT)"]
        XL["TranslationService (Translator REST)"]
        HUB["RealtimeHub (raw WebSocket)"]
    end
    IDX --> AG
    TR --> SESS
    SESS --> JOIN
    TR <-->|WebSocket| HUB
    CH --> SS
    CH --> XL
    CH --> HUB
```

What is genuinely good in the current build and worth keeping:

- **Per-speaker (unmixed) audio** is enabled (`ReceiveUnmixedMeetingAudio = true` in [BotService.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/BotService.cs)), with one `SpeechService` recognizer per MSI in [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs). Attribution is exact, not a dominant-speaker guess.
- **Idempotent join / ref-counted leave** via `_callsByJoinKey` and `TranslatorSessionRegistry`.
- **Per-connection translation fan-out** with a per-target-language cache, so two users wanting the same language only pay one Translator call.
- **Receive-only media** — the bot never plays into the meeting, which sidesteps the "bot TTS is heard by everyone" problem and keeps delivery private by construction.

## 4. Root-cause analysis of the lag

The translator latency is the sum of a sequential, batch-oriented pipeline. Each stage waits for the previous one to *fully* finish before starting.

```mermaid
flowchart LR
    A["Speaker talks"] --> B["Wait for 2000 ms<br/>of silence<br/>(segmentation)"]
    B --> C["Final transcript<br/>emitted"]
    C --> D["Translator REST<br/>round trip"]
    D --> E["WebSocket send"]
    E --> F["Browser speechSynthesis<br/>(queued, robotic)"]
```

### 4.1 The dominant cost: end-of-turn silence timeout

`SilenceTimeoutMs` is **2000 ms** in [appsettings.json](TeamsMeetingAgent/src/Agent.Core/appsettings.json) and is applied as `Speech_SegmentationSilenceTimeoutMs` in [SpeechService.cs](TeamsMeetingAgent/src/Agent.Core/Media/SpeechService.cs). Nothing is translated until the speaker pauses for two full seconds. On a long sentence the listener is already ~2 s behind before translation even begins.

### 4.2 Only *final* results are translated; partials are wasted

`SpeechService` raises a `Recognizing` (partial) event, and it is wired in `CallHandler`'s sibling local agent — but the translator path only acts on `Recognized` (final). The `RouteTranslationAsync` flow in [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs) never consumes partials, so we throw away the chance to start translating mid-sentence.

### 4.3 STT and translation are two separate network hops

We run Azure **Speech STT** to completion, then make a **separate** Azure **Translator** REST call in [TranslationService.cs](TeamsMeetingAgent/src/Agent.Teams/Media/TranslationService.cs). That is two serialized round trips. Azure Speech's **`TranslationRecognizer`** fuses STT + translation into a *single streaming* session that emits partial translations as the person speaks — collapsing two hops into one and removing the batch boundary.

### 4.4 Delivery uses the browser's Web Speech API

`onTranslated` in [translate.js](TeamsMeetingAgent/teamsoneBridge-main/public/translate.js) calls `speakLocally()` → `window.speechSynthesis`. That voice is OS/browser-dependent, often robotic, can't be tuned, and **queues** utterances — so when speech comes faster than it plays, the backlog grows and lag compounds over the meeting. The bot already has a high-quality neural PCM path (`SynthesizePcmAsync` in `SpeechService`) and the page already has a `playPcmBase64` decoder, but the bot **never sends audio** — `RouteTranslationAsync` emits text only (`audioBase64` is always absent).

### 4.5 No barge-in / no backpressure

There is no way to cut off stale playback when a new utterance arrives, and no flow control on the WebSocket. Under load the user hears an ever-lengthening tail of out-of-date translations.

### 4.6 Cold-start and reconfiguration churn

Changing source language disposes and recreates every recognizer (`OnPrefsChanged` clears `_pipelines`), forcing a fresh STT connection handshake mid-meeting. New speakers also pay a cold connection on their first utterance.

### Latency budget (rough, current vs. target)

| Stage | Current (typical) | Target | How |
|-------|-------------------|--------|-----|
| End-of-turn wait before any output | ~2000 ms | ~150–400 ms (partials) | Stream partial translations; lower segmentation timeout |
| STT → translation | 2 serial hops | 1 fused stream | `TranslationRecognizer` |
| Translation → audible | browser TTS queue, variable | streamed neural TTS, first audio < 300 ms | Bot-side streaming PCM + barge-in |
| **Perceived end-to-end** | **2.5–5 s** | **< 1 s to first words** | Combined |

## 5. Latency workstream (highest priority)

These are ordered so each one delivers a visible win on its own.

### L1 — Stream partial translations (biggest single win)

Replace the STT-then-Translator batch with Azure Speech **`TranslationRecognizer`** in `SpeechService` / `CallHandler`:

- Subscribe to `Recognizing` (partial) and `Recognized` (final) translation events.
- Push **partial** translated text to the hub continuously (debounced ~250–300 ms), and a corrected **final** when the utterance closes.
- The Translator REST call in `TranslationService` becomes the fallback path, not the hot path.

This removes the 2 s wall and one full network hop at once.

### L2 — Tune end-of-turn detection

- Lower `SilenceTimeoutMs` from 2000 to ~500–700 ms, and expose it per-deployment.
- Once L1 lands, finals are just corrections, so a shorter timeout no longer truncates meaning.

### L3 — Stream neural TTS from the bot, not the browser

- In `RouteTranslationAsync`, when the user opts into spoken delivery, call `SynthesizePcmAsync` and send `audioBase64` (the page already decodes it via `playPcmBase64`).
- Synthesize **incrementally** per sentence/clause so first audio plays while the rest is still being made.
- Keep `speechSynthesis` only as an offline/incognito-strict fallback, clearly labeled.

### L4 — Barge-in and backpressure

- Tag each utterance with a monotonically increasing sequence id; when a newer final arrives, stop/skip stale audio in the page (`AudioContext` source cancel).
- Add a small bounded queue with "drop oldest" so a slow listener never accumulates minutes of backlog.

### L5 — Keep connections warm

- Maintain a persistent recognizer per speaker; on language change, **reconfigure** rather than dispose-and-recreate where the SDK allows, or pre-open a replacement before tearing down the old one.
- Pre-warm a recognizer when a participant joins (roster event) so their first utterance isn't a cold start.

### L6 — Co-locate services

- Today Speech/Translator region is `centralindia` while the bot VM is `southeastasia`. Put the bot, Speech, and Translator in the **same region** to shave cross-region RTT off every hop.

## 6. User-experience workstream (make it feel like one product)

### U0 — Live meeting speech drives the agents (see §2.1)

This is the headline UX change. The agents must operate on **what other participants actually said**, not pasted sample text:

- Route the bot's per-speaker recognized utterances (from `CallHandler`) into the **shared meeting context** via `window.onebridge.addContext(...)`, so the running transcript reflects the real conversation.
- **Retire the "Simulated client speech" textarea** in [index.html](TeamsMeetingAgent/teamsoneBridge-main/public/index.html) as the primary input; keep it only as an optional manual override / offline fallback.
- **Drop the standalone Spanish translation demo** from the normal-bot flow. Translation remains only as the private per-user translator pillar.
- Keep agent **selection and execution manual** (dropdown + Run button) — no auto-routing or auto-firing in this iteration.
- Show the user which slice of live transcript an agent ran against, so the result is traceable to the conversation.

### U1 — Unify the translator with the meeting copilot

Right now `translate.html` is an island. Bring it home:

- Surface the translator **inside the main panel** (a tab/section of `index.html`) so language, transcript, and the text agents share one surface and one `window.onebridge` context.
- Feed the live translated transcript into the **shared meeting context** so Notes/Suggest/Risk/Ask reason over what was actually said — closing the loop between the two pillars.

### U2 — Fix "private mode mutes everyone"

`muteIncoming()` calls `toggleIncomingClientAudio`, which mutes **all** incoming audio — so selecting one speaker silences the entire room. For production:

- Default to **Overlay with ducking**: lower (not kill) original audio while the translation plays, restore on silence.
- For true Private Interpreter mode, the bot must **relay non-selected speakers** (pass-through or live caption) so the user doesn't go deaf to everyone they didn't pick. Make this an explicit, documented mode with its trade-off shown in the UI.

### U3 — Live, readable transcript + translation feed

- Show original + translation side by side with speaker labels and timestamps, partials rendered in a "typing" style that firms up on final.
- This doubles as the demo's "wow" and as an accessibility feature.

### U4 — Resilience the user can feel

- WebSocket auto-reconnect with state resync (re-send `subscribe` and re-render roster on reconnect).
- Clear, non-scary status when the bot is joining, degraded, or offline (replace the silent "demo roster" fallback with an explicit banner).
- Persist the user's language/speaker preferences across rejoins.

### U5 — Onboarding & controls

- Auto-detect the join URL reliably (the current `getMeetingDetailsVerbose` path is best-effort); guide the user when RSC permissions are missing.
- One-tap "translate everyone except me" and quick language switch without restarting the session.

## 7. Production hardening workstream

The LLD itself flags that SSO, Key Vault, rate limiting, and real incognito enforcement are out of scope for the POC. Production needs them.

| Area | Current state | Production requirement |
|------|---------------|------------------------|
| **Secrets** | Keys in `appsettings.json` / `.env` placeholders | Azure Key Vault + Managed Identity; no keys in config or client |
| **Auth** | None (POC) | Teams SSO / Entra; signed, short-lived hub tokens; validate `meetingId`+`userId` on the hub (today any socket joins and reads the roster) |
| **Hub transport** | Raw `WebSocket` on the VM, single-process | Azure SignalR (managed reconnect, groups, scale-out) or hardened WS with auth, heartbeats, and connection caps |
| **Incognito** | Header short-circuits text agents to stubs; flag passed to bot | Central `IncognitoPolicy` gate wrapping *every* egress + persistence call; redacted logging sink; zeroed buffers on session end |
| **Scale** | One meeting per VM (media pinned to host) | Horizontal pool of media hosts + routing by call; health checks; autoscale on active calls |
| **Observability** | `ActivityLog` text entries | Structured telemetry: per-stage latency (STT, translate, TTS, delivery), error rates, session counts — **content-free** so it survives incognito |
| **Resilience** | Best-effort try/catch | Retries with backoff on Speech/Translator, circuit breakers, graceful degradation banners |
| **Compliance** | "no persistence" by convention | Enforced no-record (Graph ToU), data-residency-aware region pinning, tenant-boundary attestation |

## 8. Phased delivery plan

Each phase is shippable and demoable on its own.

### Phase 1 — Kill the lag (latency)
L1 streaming partial translations, L2 segmentation tuning, L3 bot-side neural TTS, L6 region co-location.
**Exit signal:** first translated words are audible in under ~1 s of the speaker starting; no growing backlog.

### Phase 2 — Make it feel like one product (UX)
U0 live meeting speech drives the agents (retire the simulated-speech textarea and the standalone Spanish demo), U1 unify translator + copilot + shared context, U3 live transcript feed, U2 fix mute-everyone with ducking/relay.
**Exit signal:** a participant speaks, the user picks an agent (e.g. Notes or Risk), runs it, and gets a coherent result grounded in what was actually said — one surface, one context, no pasted sample text.

### Phase 3 — Resilience & polish (UX + ops)
L4 barge-in/backpressure, L5 warm connections, U4 reconnect/state resync, U5 onboarding.
**Exit signal:** drop Wi-Fi mid-session and recover without a reload; preferences persist.

### Phase 4 — Production hardening
Key Vault + Managed Identity, SSO + hub auth, SignalR transport, `IncognitoPolicy` gate, structured latency telemetry, multi-host scale.
**Exit signal:** security review passes; incognito provably blocks egress/persistence; dashboards show per-stage latency.

## 9. Concrete first changes (where to start in code)

| Goal | File | Change |
|------|------|--------|
| Live speech → agent input | [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs), [app.js](TeamsMeetingAgent/teamsoneBridge-main/public/app.js) | Route bot recognized utterances into shared context via `window.onebridge.addContext(...)`; agents run against the live transcript |
| Retire simulated input | [index.html](TeamsMeetingAgent/teamsoneBridge-main/public/index.html) | Demote the "Simulated client speech" textarea to optional override; drop the standalone Spanish translate demo |
| Stream partials | [SpeechService.cs](TeamsMeetingAgent/src/Agent.Core/Media/SpeechService.cs), [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs) | Adopt `TranslationRecognizer`; route `Recognizing` partials to the hub |
| Shorter end-of-turn | [appsettings.json](TeamsMeetingAgent/src/Agent.Core/appsettings.json) | `SilenceTimeoutMs` 2000 → ~600; make it configurable |
| Neural audio delivery | [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs) | In `RouteTranslationAsync`, send `audioBase64` from `SynthesizePcmAsync` |
| Barge-in | [translate.js](TeamsMeetingAgent/teamsoneBridge-main/public/translate.js) | Sequence ids; cancel stale `AudioContext` sources; drop-oldest queue |
| Stop muting everyone | [translate.js](TeamsMeetingAgent/teamsoneBridge-main/public/translate.js) | Default to ducking; gate full mute behind explicit Private Interpreter mode |
| Hub auth | [RealtimeHub.cs](TeamsMeetingAgent/src/Agent.Teams/Realtime/RealtimeHub.cs) | Validate a signed token + `meetingId`/`userId` before joining and serving roster |
| Latency telemetry | [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs) | Stamp and emit per-stage timings (content-free) |

## 10. Success metrics

| Metric | Baseline (today) | Production target |
|--------|------------------|-------------------|
| Time to first translated words | 2.5–5 s | < 1 s |
| Backlog growth over a 30-min call | Compounds | Bounded (drop-oldest) |
| Translation voice quality | Browser default | Azure neural |
| Reconnect after network blip | Manual reload | Automatic, < 3 s |
| Incognito egress | Convention only | Provably zero |
| Per-stage latency visibility | None | Dashboarded |

## 11. Summary

The baseline already nails the hard parts — per-speaker audio, private per-user delivery, idempotent join/leave, and a privacy model. The product gap is **latency** (a batch, two-hop pipeline that waits 2 s before it even starts) and **cohesion** (a translator island with browser-grade audio and an all-or-nothing mute). Fix latency first with streaming partial translation and bot-side neural TTS, then unify the translator with the copilot over one shared context, then harden for scale, auth, and provable privacy. That sequence turns the demo into a product without throwing away anything that already works.
