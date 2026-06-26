---
title: Onebridge — Enhancements & Fixes (implementation spec)
description: Detailed, code-accurate implementation plan for five items — fix duplicate translations, transcribe the meeting into context whenever anyone speaks (not only when the translator is started), fix the voice-agent speech-token credential error, ingest chat messages and uploaded documents into the agent context, and enable two-way (multi-user) translation.
author: Onebridge Team
ms.date: 2026-06-25
ms.topic: how-to
keywords:
  - onebridge
  - teams
  - translation
  - speech token
  - microsoft graph
  - multi-user
estimated_reading_time: 25
---

## 0. Scope and ground rules

Five work items, each grounded in the **actual current code** (file + symbol references are real). Where a Microsoft Graph or Teams detail must be confirmed against Microsoft Learn before relying on it, it is marked **[VERIFY]** rather than asserted.

| # | Item | Type | Primary files |
|---|------|------|---------------|
| 1 | Translation sometimes plays twice | Bug fix | [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs) |
| 2 | Transcribe into context whenever anyone speaks (not only on translator Start) | Feature | [app.js](TeamsMeetingAgent/teamsoneBridge-main/public/app.js), [onebridge.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/functions/onebridge.js), [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs) |
| 3 | Voice agent error: `ChainedTokenCredential authentication failed` | Bug fix | [speech.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/services/speech.js), [azureAuth.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/services/azureAuth.js) |
| 4 | Chat messages + uploaded documents feed the context | Feature | bot (new `ChatIngestService`), [manifest.json](TeamsMeetingAgent/teamsoneBridge-main/manifest/manifest.json) |
| 5 | Two-way / multi-user translation | Feature + bug fix | [Program.cs](TeamsMeetingAgent/src/Agent.Teams/Program.cs), [onebridge.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/functions/onebridge.js), [BotService.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/BotService.cs) |

Deploy reminders (already established in this repo):
- **Bot** changes → republish self-contained and run `.deploy\drive.ps1` (uploads to `onebridge340529`, Run Command redeploy to `onebridge-vm`, preserves secrets).
- **Panel/API** changes → `swa deploy` to `onebridge-swa`.
- Never run two `az` commands concurrently (they cancel each other).

---

## 1. Fix: translation sometimes plays twice

### Root cause (confirmed in code)

The bot has two paths that both call `Fanout(..., isFinal: true)` for the **same** utterance:

1. The **debounced force-finalizer** (`ForceFinalize` → `Fanout(isFinal:true)`), which fires ~2 s after partials go idle (because with unmixed audio the SDK often never emits its own final).
2. The SDK's **real** `TranslationRecognized` (`Fanout(isFinal:true)`), which *occasionally* does fire shortly after.

Today the only guard is `_lastFinalSrc` exact-string dedupe in `Fanout`:

```csharp
if (_lastFinalSrc.TryGetValue(msi, out var prev) && string.Equals(prev, sourceText, ...)) return;
```

That fails when the SDK's final text differs slightly from the last partial we force-finalized (the SDK final is often a touch longer/cleaner), so both pass → **two translations + two audio playbacks**.

### Fix — suppress the SDK final for a short window after a force-finalize

Add a per-speaker suppression timestamp set by the force-finalizer and honored only in the **SDK** final handler (the force path must still run). This is precise and does not depend on text equality.

**In [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs)** add a field next to `_lastFinalSrc`:

```csharp
private readonly ConcurrentDictionary<uint, long> _suppressSdkFinalUntil = new(); // Stopwatch ticks
private const int SuppressSdkFinalMs = 2500;
```

In `ForceFinalize`, mark the window before fanning out:

```csharp
private void ForceFinalize(uint msi)
{
    CancelFinalizeTimer(msi);
    if (_lastPartial.TryRemove(msi, out var lp) && !string.IsNullOrWhiteSpace(lp.Src))
    {
        _suppressSdkFinalUntil[msi] = Stopwatch.GetTimestamp() + (long)(SuppressSdkFinalMs / 1000.0 * Stopwatch.Frequency);
        Fanout(msi, lp.Src, lp.Tr, isFinal: true);
    }
}
```

In `GetPipeline`, change **only** the SDK `TranslationRecognized` handler to respect the window:

```csharp
speech.TranslationRecognized += (src, partials) =>
{
    CancelFinalizeTimer(m);
    _lastPartial.TryRemove(m, out _);
    if (_suppressSdkFinalUntil.TryGetValue(m, out var until) && Stopwatch.GetTimestamp() < until)
    {
        _suppressSdkFinalUntil.TryRemove(m, out _);
        return; // we already force-finalized this utterance; don't double it
    }
    Fanout(m, src, partials, isFinal: true);
};
```

Keep the existing `_lastFinalSrc` guard as a secondary safety net. Clear `_suppressSdkFinalUntil` in `Dispose` and in the source-language teardown branch of `OnPrefsChanged` (same place the other per-msi dictionaries are cleared).

**Result:** exactly one final (and one audio) per utterance, whether it came from the force-finalizer or the SDK.

---

## 2. Feature: transcribe into context whenever anyone speaks

### Current behavior (confirmed)

- The bot only **joins** the meeting when a translator session starts (`POST /api/translate/session` → `joinCall`).
- The `transcript` message is broadcast to **all hub connections**, but the **main panel never opens a hub connection** — only [translator.js](TeamsMeetingAgent/teamsoneBridge-main/public/translator.js) does, and only after **Start translator**.
- So the agent context only fills while the translator is running.

### Goal

As soon as a participant opens the Onebridge tab in a meeting, the bot should join (once) and the panel should receive the English `transcript` stream into the shared context — **without** starting a translator session.

### Design

Reuse the existing pieces; add a lightweight "observe" path.

1. **New backend endpoint** `POST /api/observe` in [onebridge.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/functions/onebridge.js): idempotently `joinCall(joinUrl)` and return `{ hubUrl, token }` (no session/speakers). This is the same as `translate/session` start minus the translator prefs.

   ```javascript
   app.http("observe", {
     methods: ["POST"], authLevel: "anonymous", route: "observe",
     handler: async (request, context) => {
       const body = await request.json().catch(() => ({}));
       if (!body.joinUrl) return { status: 400, jsonBody: { error: "Missing 'joinUrl'" } };
       try { await joinCall(body.joinUrl); } catch (err) { context.warn(`[observe] joinCall: ${err.message}`); }
       return { jsonBody: { hubUrl: hubUrl(), token: newToken(newSessionId(), body.meetingId, body.userId) } };
     }
   });
   ```

2. **Panel listens on load** ([app.js](TeamsMeetingAgent/teamsoneBridge-main/public/app.js)): when running inside a meeting, detect the join URL (same `getMeetingDetailsVerbose` path used by translator.js), call `/api/observe`, open the hub WebSocket, send a `subscribe` with **empty** `speakerIds` and **no** `targetLang`, and on `transcript` messages call `addContext`. The bot already broadcasts `transcript` to every connection independent of selection, so no bot change is required for the transcript itself.

   - Keep it passive: do **not** mute, do **not** request audio, do **not** select speakers — so this connection only accumulates context.
   - When the translator is later started, it opens its own (second) connection; both receive transcript, so guard `addContext` against duplicate consecutive lines (already done in `addContext`).

3. **Bot lifecycle implication:** the bot now joins whenever the tab is opened in a meeting. Pair this with the **ref-counted leave** from §5 so the bot leaves only when the last observer/translator disconnects.

### Trade-offs to state explicitly

- The bot becomes a visible meeting participant as soon as anyone opens the tab. That is the cost of "always transcribing." If undesired, gate behind a toggle ("Listen to meeting") in the panel that calls `/api/observe` on demand.
- Graph Communications Terms of Use still apply: transcription is transient, never persisted; honor `IncognitoPolicy` (transcript text is already redacted in incognito).

---

## 3. Fix: voice agent `ChainedTokenCredential authentication failed`

### Root cause (confirmed)

[voice.js](TeamsMeetingAgent/teamsoneBridge-main/public/voice.js) calls `GET /api/speech-token`, which calls `getSpeechToken()` → `getCognitiveToken()` in [azureAuth.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/services/azureAuth.js):

```javascript
const credential = new DefaultAzureCredential();
const result = await credential.getToken("https://cognitiveservices.azure.com/.default");
```

On **Azure Static Web Apps managed functions** there is no managed identity and no `az login`, so `DefaultAzureCredential` (a `ChainedTokenCredential`) has **no usable credential** — exactly the error chain the user saw (EnvironmentCredential / ManagedIdentityCredential / VS Code / Azure CLI / PowerShell / azd all unavailable).

> SWA *managed* functions do not support assigning a managed identity the way a standalone Function App does, so the AAD path cannot work here. The translator/OpenAI agents already use **keys** (`TRANSLATOR_KEY`, `AZURE_OPENAI_KEY`); the speech token must do the same.

### Fix — issue the speech token with the Speech key

Azure Speech exposes a token endpoint that exchanges the subscription key for a 10-minute auth token:

```text
POST https://{region}.api.cognitive.microsoft.com/sts/v1.0/issueToken
Header: Ocp-Apim-Subscription-Key: {SPEECH_KEY}
Body:   (empty)
→ 200 OK, body = the JWT auth token (text/plain)
```

Rewrite [speech.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/services/speech.js):

```javascript
async function getSpeechToken() {
  const region = process.env.SPEECH_REGION;
  const key = process.env.SPEECH_KEY;
  const voice = process.env.SPEECH_VOICE || "en-US-AvaMultilingualNeural";
  if (!region || !key) throw new Error("Speech not configured (set SPEECH_REGION and SPEECH_KEY)");

  const res = await fetch(`https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`, {
    method: "POST",
    headers: { "Ocp-Apim-Subscription-Key": key, "Content-Length": "0" }
  });
  if (!res.ok) throw new Error(`issueToken ${res.status}`);
  const authorizationToken = await res.text();
  return { authorizationToken, region, voice };
}
```

This keeps the **same response shape** (`{ authorizationToken, region, voice }`) that `voice.js` already consumes via `SpeechConfig.fromAuthorizationToken(token, region)` — no client change needed. `azureAuth.js` can stay for any AAD use elsewhere but is no longer on this path.

### Config

Add the Speech key to the SWA settings (the resource is `onebridge-speech` in `OneBridgeBot`, region `southeastasia`):

```pwsh
$sk = az cognitiveservices account keys list -n onebridge-speech -g OneBridgeBot --query key1 -o tsv
az staticwebapp appsettings set -n onebridge-swa -g onebridge-rg --setting-names "SPEECH_KEY=$sk" -o none
```

`SPEECH_REGION=southeastasia` is already set. `SPEECH_RESOURCE_ID` becomes unused for this path (harmless to leave).

> Security note: this is consistent with the existing key-based posture for the demo. For production, move keys to Key Vault and front the token endpoint with auth (see the roadmap's Phase 4).

---

## 4. Feature: chat messages and uploaded documents feed the context

This is the largest item and touches Microsoft Graph. Implement on the **bot** (it already holds a Graph-capable Entra app via `Microsoft.Graph.Communications.*`), and surface the extracted text through the existing `transcript`/context channel.

### 4.1 What's needed (and what to verify)

| Capability | Mechanism | Permission |
|------------|-----------|------------|
| Read messages in the meeting chat | Graph `GET /chats/{chatId}/messages` | RSC `ChatMessage.Read.Chat` (Application) **[VERIFY exact name/scope on Microsoft Learn]** |
| Identify file attachments in messages | message `attachments[]` with `contentType: reference` → a `driveItem` URL | included with message read |
| Download & extract file text | Graph drive item content (`/drives/{id}/items/{id}/content`) | file read scope, e.g. `Files.Read.All` (Application) **[VERIFY]** |

> **[VERIFY] before coding:** the exact RSC permission names, whether the meeting chat id is reachable from the joined call's `chatInfo.threadId`, and the file-download scope. These differ between *meeting chat* and *channel* contexts and have changed over Graph versions. Confirm against Microsoft Learn ("Get chat messages", "List attachments", "RSC permissions for chats") before relying on them.

### 4.2 Manifest — add chat RSC

The manifest currently declares only `OnlineMeetingParticipant.*`. Add the chat message read RSC under `authorization.permissions.resourceSpecific` in [manifest.json](TeamsMeetingAgent/teamsoneBridge-main/manifest/manifest.json):

```jsonc
{ "name": "ChatMessage.Read.Chat", "type": "Application" }   // [VERIFY name]
```

Bump `version`, repackage (`npm run package`), and **re-add** the app to the meeting so the new RSC is consented (RSC is granted on install, not via a settings toggle — same mechanism as the mute permission).

### 4.3 Bot — `ChatIngestService`

New service in `Agent.Teams` that, for an active call:

1. Resolves the **chat/thread id** for the meeting (from the joined call resource; `BotService.ParseJoinUrl` already extracts `ChatThreadId` for classic links — reuse it; for modern `/meet/` links, resolve via Graph **[VERIFY]**).
2. Polls `GET /chats/{chatId}/messages` (e.g. every 10–15 s, tracking the last-seen message id), or subscribes to a Graph change-notification webhook **[VERIFY feasibility]**.
3. For each new message:
   - Append the message **text** (HTML-stripped) to context as `Chat — {sender}: {text}`.
   - For each attachment of `contentType: reference`, fetch the driveItem content and **extract text**:
     - `.txt`/`.md`/`.csv` → read as UTF-8.
     - `.docx` → unzip, read `word/document.xml`, strip tags (or use a library such as `DocumentFormat.OpenXml`).
     - `.pdf` → a PDF text extractor (e.g. `PdfPig`).
     - Cap extracted text (e.g. first ~4 000 chars per file) to bound prompt size.
   - Append as `Document {fileName}: {extractedText}`.
4. Push each appended item to panels via a hub message reusing the transcript channel:

   ```csharp
   _ = _hub.BroadcastAsync(new { type = "transcript", speaker = "Chat", text = _incognito.RedactContent(anyIncognito, line), ts = ... });
   ```

   The panel's existing `onTranscript` → `addContext` then folds it into the same English context the agents already use. No new client message type required.

### 4.4 Incognito & limits

- Route every Graph call and every appended line through `IncognitoPolicy` (`AllowExternalTools`/`RedactContent`). In incognito, **disable** chat/file ingestion entirely (Graph is an external store).
- Never persist file contents; hold in memory, cap size, and clear on call end (mirror the transcript buffers).

### 4.5 Phasing

- **Phase A:** chat **text** only (no files) — smallest viable, proves the Graph read + RSC.
- **Phase B:** add `.txt`/`.docx`/`.pdf` extraction.
- **Phase C:** change-notification webhook instead of polling (lower latency, more setup).

---

## 5. Feature: two-way / multi-user translation

### What already works (confirmed in code)

The translator is **already per-user**:

- Each Translator page opens its **own** hub WebSocket; `RealtimeHub` tracks one `TranslatorSession` per connection (`TranslatorSessionRegistry`), each with its **own** `TargetLang`, `SpeakerIds`, `Mode`, `Incognito`.
- `CallHandler.Fanout` iterates **all** sessions and delivers each user their own translation, keyed by `ConnectionId`.
- `BotService.JoinMeetingAsync` is **idempotent** per meeting (`_callsByJoinKey`), so multiple users joining the same meeting reuse one call.

So **bidirectional already functions**: User A (English) selects speaker B and target = English; User B (Hindi) opens Onebridge in *their* Teams client, selects speaker A and target = Hindi. Both run simultaneously; the bot fans out to each.

### How to use it (document for users)

1. Each participant adds **Onebridge** to the *same* meeting (each in their own Teams client).
2. Each opens the **Translator**, picks **their** "Translate into" language and the speaker(s) they want to hear.
3. Each clicks **Start**. The bot is already in the meeting (joined by the first starter); subsequent starts reuse it.

### The real gap to fix — ref-counted leave

There is a **multi-user bug**: `DELETE /api/translate/session` calls `leaveCall(joinUrl, sessionId)` **unconditionally** ([onebridge.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/functions/onebridge.js)), and `LeaveCallController` → `BotService.LeaveMeetingAsync` **deletes the call**. So if **one** user stops, the bot **leaves for everyone**. Also, `RealtimeHub.AllDisconnected` exists but is **subscribed by nobody**, so the "leave when the last connection closes" path is dead.

Fix so the bot leaves only when the **last** user is gone:

1. **Stop force-leaving on per-user stop.** In the `DELETE` handler of `translate/session`, **remove** the `leaveCall` call (just acknowledge the unsubscribe). The client already sends `unsubscribe` over the WS and closes the socket.

2. **Wire `AllDisconnected` to leave.** The bot is pinned to one meeting per host, so when the **last** hub connection closes, leave the active call. In [Program.cs](TeamsMeetingAgent/src/Agent.Teams/Program.cs), after building services:

   ```csharp
   var hub = app.Services.GetRequiredService<RealtimeHub>();
   var bot = app.Services.GetRequiredService<IBotService>();
   hub.AllDisconnected += async () =>
   {
       // Leave whatever meeting is currently active (single call per host).
       await bot.LeaveActiveAsync();
   };
   ```

   Add `LeaveActiveAsync()` to `IBotService`/`BotService` that deletes the current call(s) in `_callsByJoinKey` (it already tracks them). This replaces the join-URL-specific leave with "leave when truly idle."

3. **Optional grace period.** Debounce `AllDisconnected` by ~10–30 s so a reconnect (e.g., a page refresh) doesn't bounce the bot out and back in.

> With §2 (observe-on-load), "connections" includes passive observers, so the bot stays while *anyone* has the tab open and leaves shortly after the last person closes it.

### Notes / limits

- **Self-translation suppression:** `Fanout` already skips a translation when the target equals the source for that line, so a user won't hear their own language echoed.
- **One host = one meeting:** the media bot serves a single meeting per VM (media is pinned). Multiple *users* in that one meeting are fine; multiple *concurrent meetings* need the multi-host pool (roadmap P4-T5), out of scope here.

---

## 6. Suggested order & verification

| Step | Item | Why first |
|------|------|-----------|
| 1 | §3 speech-token key fix | Smallest, unblocks the voice agent immediately (panel/API redeploy only) |
| 2 | §1 double-translation suppression | Small bot fix, removes the most visible remaining glitch |
| 3 | §5 ref-counted leave | Required before §2 so observers don't drop the bot |
| 4 | §2 observe-on-load transcription | Builds on §5 |
| 5 | §4 chat/document ingestion | Largest; do after verifying Graph RSC details |

### Per-item acceptance checks

- **§1:** Speak one sentence with a pause → exactly **one** translated line and **one** audio playback (confirm via the bot `/activity` log showing a single `xlate` per utterance).
- **§2:** Open the tab, do **not** start the translator, have someone speak → `Meeting context` count rises (English).
- **§3:** Click **Start Voice Agent** → no credential error; "Listening…" appears; `/api/speech-token` returns `{ authorizationToken, region, voice }`.
- **§4:** Post a message / upload a `.txt` in the meeting chat → it appears in the context within one poll interval; in incognito it does **not**.
- **§5:** Two users translate simultaneously in opposite directions; one stops → the other keeps working; the bot leaves only after both stop (check `/healthz` `activeCalls`).

---

## 7. File-change summary

| Item | Files to change | New files |
|------|-----------------|-----------|
| §1 | [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs) | — |
| §2 | [onebridge.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/functions/onebridge.js), [app.js](TeamsMeetingAgent/teamsoneBridge-main/public/app.js) | — |
| §3 | [speech.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/services/speech.js) (+ SWA `SPEECH_KEY`) | — |
| §4 | [manifest.json](TeamsMeetingAgent/teamsoneBridge-main/manifest/manifest.json), bot DI wiring | `Agent.Teams/Bot/ChatIngestService.cs` |
| §5 | [Program.cs](TeamsMeetingAgent/src/Agent.Teams/Program.cs), [IBotService.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/IBotService.cs), [BotService.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/BotService.cs), [onebridge.js](TeamsMeetingAgent/teamsoneBridge-main/api/src/functions/onebridge.js) | — |

Everything above maps to existing symbols and flows; the only **[VERIFY]** items are the Microsoft Graph permission names/endpoints in §4, which must be checked against Microsoft Learn before implementation.
