---
title: Onebridge — Implementation Plan (Near-Production)
description: A structured, task-level implementation guide that turns the Onebridge Production Hardening & Latency Roadmap into concrete, verifiable engineering work across the media bot (.NET), the realtime hub, the Teams web app, and the Azure Functions backend.
author: Onebridge Team
ms.date: 2026-06-25
ms.topic: how-to
keywords:
  - onebridge
  - implementation plan
  - real-time translation
  - latency
  - teams media bot
  - azure speech
estimated_reading_time: 40
---

## 0. How to use this document

This plan is the executable companion to [PRODUCTION-ROADMAP.md](PRODUCTION-ROADMAP.md). The roadmap explains *what* and *why*; this document defines *how*, broken into ordered tasks that an engineer (or an agent) can implement and verify one at a time.

Each task uses a fixed shape:

- **ID** — stable identifier (e.g. `P1-T1`). Reference it in commits and PRs.
- **Goal** — the single outcome the task delivers.
- **Files** — the exact files to touch (workspace-relative).
- **Steps** — ordered, concrete actions.
- **Code sketch** — illustrative shape of the change (adapt to the real signatures).
- **Acceptance criteria** — observable conditions that mean "done".
- **Verify** — how to prove it.

Rules for whoever implements this:

1. Do tasks in the listed order within a phase; phases are mostly sequential but some tasks run in parallel (noted in the dependency graph in §7).
2. Read the target file before editing it; the sketches are directional, not literal diffs.
3. Keep every change behind config or a flag where it alters runtime behavior, so a phase can ship dark.
4. After each task, run the **Verify** step before moving on.
5. Never persist meeting media or content in logs — this constraint overrides convenience everywhere.

## 1. Architecture targets (end state of this plan)

```mermaid
flowchart TB
    subgraph Teams["Teams client (per user)"]
        PANEL["Unified panel<br/>index.html + app.js<br/>(agents + translator + live transcript)"]
    end
    subgraph SWA["Static Web App + Functions"]
        AG["/api/* agents"]
        SESS["/api/translate/session"]
        TOK["/api/speech-token"]
    end
    subgraph BOT["Media bot (Windows VM, .NET 8)"]
        CH["CallHandler<br/>(per-MSI streaming pipelines)"]
        TR["TranslationRecognizer<br/>(fused STT+MT, partials)"]
        TTS["Streaming neural TTS"]
        HUB["RealtimeHub<br/>(auth + transcript + translated + audio)"]
        TEL["Latency telemetry (content-free)"]
    end
    PANEL -->|agents| AG
    PANEL -->|start/stop| SESS
    PANEL <-->|WS: roster, transcript, translated, audio| HUB
    CH --> TR
    CH --> TTS
    CH --> HUB
    CH --> TEL
```

The three deliverables that define "near-production":

1. **Sub-second translation** — fused streaming STT+MT with partials and bot-side neural audio.
2. **One cohesive surface** — agents run on live meeting speech; translator lives in the same panel; no simulated-text input.
3. **Hardened** — authenticated hub, secrets in Key Vault, enforced incognito, latency telemetry.

## 2. Prerequisites and conventions

### 2.1 Toolchain

| Tool | Version | Used for |
|------|---------|----------|
| .NET SDK | 8.0+ | `Agent.Core`, `Agent.Teams` |
| Node.js | 20 LTS | `api/`, `server/`, frontend |
| Azure CLI | latest | provisioning, Key Vault, role assignment |
| SWA CLI | latest | local Static Web App + Functions |

### 2.2 Configuration keys (no secrets in source)

These already exist as placeholders in [appsettings.json](TeamsMeetingAgent/src/Agent.Core/appsettings.json); this plan adds a few. All real values come from environment/Key Vault, never committed.

| Key | Owner | New? | Purpose |
|-----|-------|------|---------|
| `Speech:SilenceTimeoutMs` | bot | existing | End-of-turn detection (lowered in P1) |
| `Speech:TranslationMode` | bot | **new** | `recognizer` (fused) or `rest` (legacy) toggle |
| `Speech:PartialDebounceMs` | bot | **new** | Throttle for partial translations |
| `Speech:SpeakDelivery` | bot | **new** | `text`, `audio`, or `both` |
| `Hub:TokenSigningKey` | bot | **new** | Validates hub access tokens |
| `Hub:RequireAuth` | bot | **new** | Flag to enforce hub auth |

### 2.3 Branch & commit convention

- One branch per phase: `feat/p1-latency`, `feat/p2-ux`, etc.
- Commit subjects prefixed with the task ID: `P1-T1: stream partial translations`.

### 2.4 Feature flags

Add a single options object read at startup so each phase can ship inert:

```csharp
// Agent.Core/Configuration/FeatureFlags.cs (new)
public sealed class FeatureFlags
{
    public bool StreamingTranslation { get; set; } = false; // P1
    public bool BotNeuralAudio { get; set; } = false;       // P1
    public bool LiveTranscriptToAgents { get; set; } = false; // P2
    public bool HubAuth { get; set; } = false;              // P4
}
```

Frontend mirrors flags via a `/api/config` endpoint (added in `P2-T0`).

## 3. Phase 1 — Kill the lag

Goal: perceived end-to-end translation under ~1 second to first words, no compounding backlog. Maps to roadmap §5 (L1–L6) and §8 Phase 1.

### P1-T1 — Add a streaming translation mode to SpeechService

- **Goal:** Fuse STT + machine translation into one streaming session that emits partial and final translations.
- **Files:** [SpeechService.cs](TeamsMeetingAgent/src/Agent.Core/Media/SpeechService.cs), [BotOptions.cs](TeamsMeetingAgent/src/Agent.Core/Configuration/BotOptions.cs)
- **Steps:**
  1. Add `using Microsoft.CognitiveServices.Speech.Translation;`.
  2. Add `SpeechTranslationConfig` creation paralleling `CreateSpeechConfig` (same key/AAD auth), setting `SpeechRecognitionLanguage` (or auto-detect) and `AddTargetLanguage(targetLang)`.
  3. Add `StartTranslationFromPushStreamAsync(string? sourceLang, IEnumerable<string> targetLangs)` that builds a `TranslationRecognizer` over the existing push stream.
  4. Expose two new events: `TranslationRecognizing(string sourceText, IReadOnlyDictionary<string,string> partials)` and `TranslationRecognized(...)`.
  5. Keep the existing `Recognized`/`Recognizing` STT path intact for the local agent and as fallback.
- **Code sketch:**

```csharp
public event Action<string, IReadOnlyDictionary<string, string>>? TranslationRecognizing;
public event Action<string, IReadOnlyDictionary<string, string>>? TranslationRecognized;

public async Task StartTranslationFromPushStreamAsync(string? sourceLang, IEnumerable<string> targetLangs)
{
    _pushStream = AudioInputStream.CreatePushStream(PcmFormat);
    var cfg = CreateTranslationConfig(sourceLang); // key/AAD + segmentation timeout
    foreach (var t in targetLangs) cfg.AddTargetLanguage(ShortCode(t));
    _translator = new TranslationRecognizer(cfg, AudioConfig.FromStreamInput(_pushStream));
    _translator.Recognizing += (_, e) => TranslationRecognizing?.Invoke(e.Result.Text, e.Result.Translations);
    _translator.Recognized  += (_, e) => { if (e.Result.Reason == ResultReason.TranslatedSpeech)
                                              TranslationRecognized?.Invoke(e.Result.Text, e.Result.Translations); };
    await _translator.StartContinuousRecognitionAsync();
}
```

- **Acceptance criteria:** With `Speech:TranslationMode=recognizer`, a single recognizer yields partial translations while a person is still speaking.
- **Verify:** Unit/integration: feed a recorded 16 kHz PCM clip via `PushAudio`; assert ≥2 `TranslationRecognizing` events fire before `TranslationRecognized`.

### P1-T2 — Drive CallHandler from streaming translations

- **Goal:** Replace the final-only, REST-based `RouteTranslationAsync` hot path with streaming partial/final delivery.
- **Files:** [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs)
- **Steps:**
  1. In `GetPipeline`, when `FeatureFlags.StreamingTranslation` is on, start the translation recognizer with the union of target languages currently requested across `_registry.Sessions`.
  2. Subscribe to `TranslationRecognizing`/`TranslationRecognized`; on each, resolve speaker by MSI (existing `ResolveParticipantByMsi`) and fan out to subscribed sessions.
  3. Tag every payload with a per-speaker monotonic `seq` and an `isFinal` flag.
  4. When the set of requested target languages changes (`OnPrefsChanged`), reconfigure target languages (see P1-T6) instead of tearing down.
  5. Keep `TranslationService` REST as the fallback when the flag is off.
- **Code sketch:**

```csharp
speech.TranslationRecognizing += (src, partials) => Fanout(msi, src, partials, isFinal:false);
speech.TranslationRecognized  += (src, partials) => Fanout(msi, src, partials, isFinal:true);

void Fanout(uint msi, string src, IReadOnlyDictionary<string,string> partials, bool isFinal)
{
    var (speakerId, speakerName) = ResolveParticipantByMsi(msi);
    if (speakerId is null) return;
    var seq = NextSeq(msi);
    foreach (var s in _registry.Sessions)
    {
        if (!s.SpeakerIds.Contains(speakerId)) continue;
        if (!partials.TryGetValue(ShortCode(s.TargetLang), out var translated)) continue;
        _ = _hub.SendToAsync(s.ConnectionId, new {
            type = "translated", seq, isFinal,
            speaker = speakerName,
            original = s.Incognito ? null : src,
            translated, lang = s.TargetLang
        });
    }
}
```

- **Acceptance criteria:** Subscribed users receive `translated` messages with `isFinal:false` mid-utterance, then a corrected `isFinal:true`.
- **Verify:** Two-session manual test (two languages); confirm partials precede finals and same-language self-speech is still suppressed.

### P1-T3 — Lower and expose end-of-turn timeout

- **Goal:** Shorter segmentation so finals arrive sooner without truncating meaning.
- **Files:** [appsettings.json](TeamsMeetingAgent/src/Agent.Core/appsettings.json), [SpeechService.cs](TeamsMeetingAgent/src/Agent.Core/Media/SpeechService.cs)
- **Steps:**
  1. Set `Speech:SilenceTimeoutMs` to `600`.
  2. Confirm the value flows into both the STT and translation configs.
- **Acceptance criteria:** Finals close ~600 ms after the speaker pauses.
- **Verify:** Timed log of pause→final on a sample clip.

### P1-T4 — Stream neural TTS audio from the bot

- **Goal:** Replace browser `speechSynthesis` with high-quality bot-synthesized PCM, sent incrementally.
- **Files:** [SpeechService.cs](TeamsMeetingAgent/src/Agent.Core/Media/SpeechService.cs), [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs)
- **Steps:**
  1. Add a per-target-voice synthesizer cache in `SpeechService` (voice chosen by target language).
  2. Add `SynthesizePcmStreamAsync(text, voice, chunkCallback)` that emits PCM as it synthesizes (use the SDK's streaming/`Synthesizing` event) rather than the current one-shot `SpeakTextAsync`.
  3. In `CallHandler.Fanout`, when `FeatureFlags.BotNeuralAudio` and the session opts into audio (`Speech:SpeakDelivery`), synthesize the **final** translation per language once and stream `audio` frames to subscribers as base64, tagged with the same `seq`.
  4. Synthesize only finals (not every partial) to bound cost.
- **Code sketch:**

```csharp
await _speech.SynthesizePcmStreamAsync(translated, VoiceFor(lang), chunk =>
    _hub.SendToAsync(connId, new { type = "audio", seq, lang, audioBase64 = Convert.ToBase64String(chunk) }));
```

- **Acceptance criteria:** Page plays neural audio via the existing `playPcmBase64`; first audio chunk arrives < 300 ms after the final.
- **Verify:** Network trace shows `audio` frames; listening test confirms neural voice, not browser default.

### P1-T5 — Barge-in and backpressure on the client

- **Goal:** Stale audio is cut when a newer utterance arrives; backlog never grows.
- **Files:** [translate.js](TeamsMeetingAgent/teamsoneBridge-main/public/translate.js) (and the unified panel after P2-T1)
- **Steps:**
  1. Track the latest `seq` per speaker; ignore/stop playback for any `seq` lower than the latest.
  2. Maintain a bounded playback queue (e.g. max 2 buffers); drop oldest on overflow.
  3. Keep a handle to the current `AudioBufferSourceNode` and call `stop()` on supersede.
- **Code sketch:**

```javascript
const playing = new Map(); // speaker -> {seq, src}
function enqueueAudio(speaker, seq, buf) {
  const cur = playing.get(speaker);
  if (cur && seq < cur.seq) return;            // stale
  if (cur && cur.src) { try { cur.src.stop(); } catch {} }
  const src = audioCtx.createBufferSource();
  src.buffer = buf; src.connect(audioCtx.destination); src.start();
  playing.set(speaker, { seq, src });
}
```

- **Acceptance criteria:** Rapid consecutive utterances never stack; only the newest plays to completion.
- **Verify:** Play three quick clips; confirm no overlapping audio and no growing delay.

### P1-T6 — Warm connections and reconfigure-in-place

- **Goal:** No cold-start handshake on first utterance or language change.
- **Files:** [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs), [SpeechService.cs](TeamsMeetingAgent/src/Agent.Core/Media/SpeechService.cs)
- **Steps:**
  1. On participant join (roster event), pre-create that speaker's pipeline.
  2. On target-language set change, call `recognizer.AddTargetLanguage`/`RemoveTargetLanguage` if supported; only dispose when the source language itself changes.
  3. When a teardown is unavoidable, open the replacement recognizer before disposing the old one.
- **Acceptance criteria:** Switching target language mid-meeting introduces no audible gap or extra startup latency.
- **Verify:** Toggle languages during a session; measure no spike in pause→first-partial time.

### P1-T7 — Co-locate Speech/Translator with the bot region

- **Goal:** Remove cross-region RTT (`centralindia` vs `southeastasia`).
- **Files:** infra/config (`Speech:Region`, Translator region), deployment scripts under [scripts/](scripts/)
- **Steps:** Provision Speech + Translator in the bot's region; update config; redeploy.
- **Acceptance criteria:** Per-hop latency drops measurably.
- **Verify:** Compare telemetry (after P4-T4) before/after.

**Phase 1 exit:** first translated words audible < ~1 s; barge-in prevents backlog; neural audio in place.

## 4. Phase 2 — One cohesive product

Goal: agents act on live meeting speech; translator and copilot share one surface; the simulated-text demo is gone. Maps to roadmap §6 (U0–U5) and §2.1.

### P2-T0 — Expose feature flags and a config endpoint

- **Goal:** Frontend can read which capabilities are live.
- **Files:** `api/src/functions/onebridge.js`, frontend bootstrap in [app.js](TeamsMeetingAgent/teamsoneBridge-main/public/app.js)
- **Steps:** Add `GET /api/config` returning the public subset of flags; cache client-side at load.
- **Acceptance criteria:** `window.onebridge.flags` is populated on load.
- **Verify:** `GET /api/config` returns JSON; UI reads it.

### P2-T1 — Merge the translator into the main panel

- **Goal:** Eliminate the `translate.html` island; one surface, one `window.onebridge` context.
- **Files:** [index.html](TeamsMeetingAgent/teamsoneBridge-main/public/index.html), [app.js](TeamsMeetingAgent/teamsoneBridge-main/public/app.js), [translate.js](TeamsMeetingAgent/teamsoneBridge-main/public/translate.js), [styles.css](TeamsMeetingAgent/teamsoneBridge-main/public/styles.css), [staticwebapp.config.json](TeamsMeetingAgent/teamsoneBridge-main/public/staticwebapp.config.json)
- **Steps:**
  1. Add a "Translator" section/tab inside `index.html` (language picker, speaker list, mode, Start/Stop, live feed).
  2. Move the reusable logic from `translate.js` into a module imported by the panel; keep one shared WebSocket connection and one shared context store.
  3. Keep `translate.html` as a thin redirect for backward compatibility, or remove its manifest route.
- **Acceptance criteria:** Translator controls and agent controls coexist on one page sharing state.
- **Verify:** Start translation and run an agent without navigating away; both work against the same context.

### P2-T2 — Stream the live transcript from the bot to the panel

- **Goal:** Bot's recognized utterances become a `transcript` stream the panel can consume.
- **Files:** [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs), [RealtimeHub.cs](TeamsMeetingAgent/src/Agent.Teams/Realtime/RealtimeHub.cs)
- **Steps:**
  1. In `OnRecognizedFromSpeaker` (or the streaming final from P1-T2), emit a `transcript` hub message `{ type:"transcript", speaker, text, lang, ts }` to all connections in the meeting — independent of translation selection.
  2. Honor incognito: when any/all sessions are incognito, omit content per the policy (see P4-T3); otherwise include text.
  3. Add a lightweight broadcast helper if needed (the hub already has `BroadcastAsync`).
- **Acceptance criteria:** The panel receives a running transcript of who said what.
- **Verify:** Speak in a meeting; transcript lines appear with speaker labels.

### P2-T3 — Feed live transcript into the shared agent context

- **Goal:** Agents reason over real speech, not pasted text.
- **Files:** [app.js](TeamsMeetingAgent/teamsoneBridge-main/public/app.js)
- **Steps:**
  1. On each `transcript` message, call `window.onebridge.addContext(\`${speaker}: ${text}\`)`.
  2. Cap the rolling context (mirror the bot's `RollingContextChars` ~4000) to bound prompt size.
  3. Show the active context count (the existing `#contextCount`).
- **Acceptance criteria:** Running an agent uses the accumulated live transcript as `context`.
- **Verify:** Speak two requirements aloud, run *Suggest* without typing; result reflects the spoken content.

### P2-T4 — Retire the simulated-speech input and standalone Spanish demo

- **Goal:** Make live speech the primary input; demote the textarea.
- **Files:** [index.html](TeamsMeetingAgent/teamsoneBridge-main/public/index.html), [app.js](TeamsMeetingAgent/teamsoneBridge-main/public/app.js)
- **Steps:**
  1. Move the "Simulated client speech" textarea behind an "Advanced / manual input" disclosure, defaulted closed, used only as override/offline fallback.
  2. Remove "Translate" as a standalone agent action from the main dropdown (translation lives in the translator section now).
  3. Keep agent **selection and Run manual** — no auto-firing.
- **Acceptance criteria:** Default UI has no simulated-text box front-and-center and no standalone translate action.
- **Verify:** Fresh load shows live-transcript-driven agents; manual override is opt-in.

### P2-T5 — Fix "private mode mutes everyone"

- **Goal:** Selecting one speaker must not silence the whole room.
- **Files:** [translate.js](TeamsMeetingAgent/teamsoneBridge-main/public/translate.js)/panel module, [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs)
- **Steps:**
  1. Default mode = **Overlay with ducking**: do not call `toggleIncomingClientAudio`; instead lower local playback gain while translated audio plays, restore on silence.
  2. Keep **Private Interpreter** as an explicit, labeled mode that mutes incoming audio; in that mode, have the bot relay non-selected speakers as transcript (or optional audio) so the user isn't deaf to them.
  3. Surface the trade-off in the UI.
- **Acceptance criteria:** Overlay is default and non-destructive; full mute is opt-in with a relay.
- **Verify:** Select one of three speakers; the other two remain audible (overlay) or are relayed (private).

### P2-T6 — Live transcript + translation feed UI

- **Goal:** Readable, real-time, accessible feed.
- **Files:** [index.html](TeamsMeetingAgent/teamsoneBridge-main/public/index.html), [styles.css](TeamsMeetingAgent/teamsoneBridge-main/public/styles.css), panel module
- **Steps:** Render original + translation with speaker + timestamp; partials in a "typing" style that firms up on `isFinal`.
- **Acceptance criteria:** Feed updates live; partials visibly settle into finals.
- **Verify:** Visual check during a session.

**Phase 2 exit:** participant speaks → user picks an agent → coherent result grounded in real speech; one surface; no pasted-text dependency.

## 5. Phase 3 — Resilience & polish

Goal: survive network blips, no cold starts, smooth onboarding. Maps to roadmap §5 (L4–L5) and §6 (U4–U5).

### P3-T1 — WebSocket auto-reconnect with state resync

- **Files:** panel module / [translate.js](TeamsMeetingAgent/teamsoneBridge-main/public/translate.js)
- **Steps:** Exponential backoff reconnect; on reopen, re-send `subscribe` with current prefs and re-render roster; resume from latest `seq`.
- **Acceptance criteria:** Killing the socket recovers within a few seconds without a page reload.
- **Verify:** Drop network mid-session; confirm automatic recovery.

### P3-T2 — Honest connection status (replace silent demo fallback)

- **Files:** panel module, [translate.js](TeamsMeetingAgent/teamsoneBridge-main/public/translate.js)
- **Steps:** Replace `enterDemoMode()` silent roster with explicit "bot joining / degraded / offline" banners; only use demo data behind an explicit dev flag.
- **Acceptance criteria:** Users always know the real state.
- **Verify:** Force bot unreachable; banner explains it.

### P3-T3 — Persist user preferences across rejoins

- **Files:** panel module
- **Steps:** Persist language/speakers/mode in local storage keyed by meeting; restore on load.
- **Acceptance criteria:** Rejoining restores prior selections.
- **Verify:** Leave and rejoin; prefs return.

### P3-T4 — Reliable join-URL detection and RSC guidance

- **Files:** panel module, [manifest.json](TeamsMeetingAgent/appPackage/manifest.json)
- **Steps:** Harden `getMeetingDetailsVerbose` usage; when RSC permissions are missing, show actionable guidance to re-add the app.
- **Acceptance criteria:** Join URL auto-fills when permitted; clear guidance when not.
- **Verify:** Test in a real meeting with and without RSC granted.

**Phase 3 exit:** mid-session network drop recovers without reload; preferences persist; onboarding is guided.

## 6. Phase 4 — Production hardening

Goal: authenticated hub, secrets in Key Vault, enforced incognito, latency telemetry, scale. Maps to roadmap §7 and §8 Phase 4.

### P4-T1 — Authenticate the realtime hub

- **Goal:** No anonymous socket can read the roster or receive content.
- **Files:** [RealtimeHub.cs](TeamsMeetingAgent/src/Agent.Teams/Realtime/RealtimeHub.cs), the `/api/translate/session` function, [translate.js](TeamsMeetingAgent/teamsoneBridge-main/public/translate.js)/panel module
- **Steps:**
  1. `/api/translate/session` mints a short-lived signed token binding `meetingId`+`userId`+`sessionId` (HMAC with `Hub:TokenSigningKey`, or Entra-issued).
  2. The page passes it via the existing `?access_token=` query (already supported in `connectHub`).
  3. `HandleAsync` validates the token before `GetOrAdd`/roster; reject (close) on failure when `Hub:RequireAuth` is on.
  4. Tag the connection with the verified `userId`; ignore client-asserted identity.
- **Acceptance criteria:** Unauthenticated connections are refused when the flag is on.
- **Verify:** Connect without/with a valid token; only the latter succeeds.

### P4-T2 — Secrets to Key Vault + Managed Identity

- **Files:** [Program.cs](TeamsMeetingAgent/src/Agent.Teams/Program.cs), config, [scripts/](scripts/)
- **Steps:** Move Speech/Translator/OpenAI/bot secrets to Key Vault; load via `DefaultAzureCredential`/Managed Identity (the Speech path already supports AAD); remove keys from `appsettings.json` and `.env`.
- **Acceptance criteria:** No secret values in source or config files; services authenticate via identity.
- **Verify:** Run with empty keys but identity granted; calls succeed.

### P4-T3 — Central IncognitoPolicy gate

- **Goal:** One enforced choke point for egress and persistence.
- **Files:** new `Agent.Core/Configuration/IncognitoPolicy.cs`, callers in [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs), [TranslationService.cs](TeamsMeetingAgent/src/Agent.Teams/Media/TranslationService.cs), `api/src/services/*`
- **Steps:**
  1. Add a policy object consulted before every external call (OpenAI, Translator, Speech, Search, Web, Graph) and before any log of content.
  2. In incognito, drop content fields before logging (redaction sink) and zero buffers on session end.
  3. Make the flag sticky per session; toggling creates a clean session boundary (wipe buffers).
- **Acceptance criteria:** With incognito on, no content reaches logs and disallowed egress is blocked.
- **Verify:** Run a session in incognito; inspect logs (no content) and network (no disallowed calls).

### P4-T4 — Content-free latency telemetry

- **Goal:** Per-stage latency visibility that survives incognito.
- **Files:** [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs), new `Agent.Core/Diagnostics/Metrics.cs`
- **Steps:** Stamp timestamps at audio-in, first-partial, final, first-audio-out, delivery; emit durations only (no text) to logs/App Insights.
- **Acceptance criteria:** Dashboards show STT/translate/TTS/delivery latencies and error rates.
- **Verify:** Metrics appear with no content fields.

### P4-T5 — Multi-host scale routing

- **Goal:** More than one concurrent meeting.
- **Files:** [scripts/](scripts/), bot host config
- **Steps:** Introduce a host pool with routing by call/meeting; health checks; autoscale on active-call count.
- **Acceptance criteria:** Two concurrent meetings run on separate hosts without interference.
- **Verify:** Start two meetings; confirm isolation and routing.

**Phase 4 exit:** hub auth enforced; secrets in Key Vault; incognito provably blocks egress/persistence; latency dashboarded; multi-meeting capable.

## 7. Dependency graph & sequencing

```mermaid
flowchart LR
    P1T1 --> P1T2 --> P1T4 --> P1T5
    P1T3 --> P1T2
    P1T2 --> P1T6
    P1T7
    P2T0 --> P2T1 --> P2T2 --> P2T3 --> P2T4
    P1T2 --> P2T2
    P2T1 --> P2T5
    P2T2 --> P2T6
    P2T1 --> P3T1 --> P3T2 --> P3T3 --> P3T4
    P2T1 --> P4T1
    P4T2
    P1T2 --> P4T3
    P1T2 --> P4T4 --> P4T5
```

Recommended order: P1 (T1→T2→T3→T4→T5→T6, T7 anytime) → P2 (T0→T1→T2→T3→T4→T5→T6) → P3 → P4. P4-T2 (Key Vault) and P1-T7 (region) can run in parallel early.

## 8. Testing strategy

| Layer | What | How |
|-------|------|-----|
| Bot unit | Streaming events, seq ordering, incognito redaction | xUnit with recorded PCM fixtures fed via `PushAudio` |
| Bot integration | Join → transcript → translated → audio | Test meeting + scripted speech; assert hub messages |
| Frontend | Barge-in, reconnect, context accumulation | Playwright against the panel with a mock hub |
| Latency | Pause→first-partial, final→first-audio | Telemetry assertions (P4-T4) on sample clips |
| Security | Hub auth, no-secret-in-source, incognito egress | Negative tests: unauth socket rejected; log/network scans |
| Privacy | No media persisted, no content logged | Log inspection + storage assertions in incognito |

Definition of done per task = acceptance criteria met **and** the relevant test(s) above pass.

## 9. Rollout & rollback

- Each phase ships behind its feature flags; enable per environment (dev → staging → prod).
- Keep the legacy paths (REST translation, browser TTS, simulated input) until the streaming path is validated in staging, then remove.
- Rollback = flip the phase's flags off; no schema or destructive migration is introduced by this plan.

## 10. Risk register

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| `TranslationRecognizer` partials noisy/jittery | Medium | Medium | Debounce partials (`PartialDebounceMs`); only synth audio on finals |
| Neural TTS cost/throughput under many languages | Medium | Medium | Synthesize finals only; cache per-language; cap concurrent voices |
| Private Interpreter relay adds latency | Medium | Low | Default to overlay+ducking; relay as transcript first, audio optional |
| Hub auth breaks existing demo flow | Low | Medium | Gate behind `Hub:RequireAuth`; stage before enforcing |
| Region migration disrupts running bot | Low | Medium | Provision new region side-by-side; cut over off-hours |
| Incognito gaps (a path bypasses the policy) | Medium | High | Single choke point; code review checklist; negative tests |

## 11. Traceability to the roadmap

| Roadmap item | Implementation tasks |
|--------------|----------------------|
| L1 streaming partials | P1-T1, P1-T2 |
| L2 segmentation tuning | P1-T3 |
| L3 bot neural TTS | P1-T4 |
| L4 barge-in/backpressure | P1-T5 |
| L5 warm connections | P1-T6 |
| L6 co-location | P1-T7 |
| U0 live speech drives agents | P2-T2, P2-T3, P2-T4 |
| U1 unify surfaces | P2-T1 |
| U2 fix mute-everyone | P2-T5 |
| U3 live feed | P2-T6 |
| U4 resilience | P3-T1, P3-T2, P3-T3 |
| U5 onboarding | P3-T4 |
| Hardening (auth/secrets/incognito/telemetry/scale) | P4-T1..T5 |

This plan, executed in order with each task's Verify step, turns the roadmap into a working near-production Onebridge without discarding anything that already works.
