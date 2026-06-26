---
title: Onebridge — Code Logic Scan: Known Bugs & Risks
description: A grounded review of the Onebridge bot + panel code identifying real bugs and correctness risks, with root cause, exact location, when they bite, and a suggested fix for each. No speculative or hallucinated findings — every item maps to actual code.
author: Onebridge Team
ms.date: 2026-06-25
ms.topic: reference
keywords:
  - onebridge
  - bugs
  - concurrency
  - translation
  - teams bot
estimated_reading_time: 12
---

## 0. How to read this

Each item lists **Severity**, **Where** (file + symbol), **What happens**, **When it bites**, and a **Fix**. Severity reflects impact on a real demo / multi-user use, not theoretical purity. Items are ordered worst-first.

| # | Bug | Severity | Affects |
|---|-----|----------|---------|
| 1 | Concurrent neural-audio synthesis shares one sink → wrong/garbled audio | **High** | Multi-user (two users, same speaker) |
| 2 | Live transcript added to context twice (observe + translator) | Medium | Context quality |
| 3 | AAD Speech token never refreshed → recognizer dies after ~1 h | Medium | Long meetings (only if using AAD, not a key) |
| 4 | Server-side audio "barge-in" can truncate a sentence the client is queuing | Medium | Fast back-to-back speech |
| 5 | Near-duplicate (Jaccard) dedupe can suppress *distinct* similar sentences | Low–Med | Repetitive speech |
| 6 | Per-`seq` latency dictionaries grow unbounded within a call | Low | Very long meetings |
| 7 | Legacy (non-streaming) path never broadcasts transcript → no context | Low | Only if `StreamingTranslation` is off |
| 8 | `_lastRealAudioAt` not cleared on source-language change | Low | Cosmetic / micro |

---

## 1. Concurrent neural-audio synthesis shares a single sink (High)

**Where:** `SpeechService.SynthesizePcmStreamAsync` / `GetVoiceSynth` in [SpeechService.cs](TeamsMeetingAgent/src/Agent.Core/Media/SpeechService.cs); caller `CallHandler.SpeakToAsync` in [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs).

**What happens:** `SynthesizePcmStreamAsync` routes audio chunks through a **single shared field**:

```csharp
_pcmChunkSink = onChunk;                 // overwritten by every call
...
s.Synthesizing += (_, e) => { var sink = _pcmChunkSink; if (sink != null ...) sink(e.Result.AudioData); };
```

In `CallHandler.Fanout`, on each final the bot loops over **all** subscribed sessions and fires audio **concurrently** (fire-and-forget) on the **same** per-speaker `SpeechService`:

```csharp
foreach (var s in _registry.Sessions) { ... _ = SpeakToAsync(msi, s.ConnectionId, seq, translated, s.TargetLang, speakerName); }
```

So two concurrent `SpeakToAsync` calls on the same pipeline overwrite `_pcmChunkSink` → one user's audio chunks get delivered to the other user's connection (or dropped). If two users pick the **same** target language, they also call `SpeakTextAsync` concurrently on the **same** cached voice synthesizer, which the Speech SDK does not support → cancellations / garbled audio.

**When it bites:** Two (or more) users translating the **same speaker** with `BotNeuralAudio` on — i.e., exactly the bidirectional/multi-user scenario. Single-user is mostly safe because turns are sequential.

**Fix:** Don't share a sink. Either (a) pass the sink into the synthesizer per call by giving each session its **own** synthesizer (cache keyed by `voice + connectionId`), or (b) synthesize PCM **once per target language** (not per session) via a method that returns the bytes, then fan the same bytes out to each session for that language. Option (b) also removes duplicate synthesis cost.

---

## 2. Live transcript is added to the agent context twice (Medium)

**Where:** `app.js` observe connection (`onmessage` → `addContext`) and `translator.js` `onTranscript` → `window.onebridge.addContext`, both in [public/](TeamsMeetingAgent/teamsoneBridge-main/public/). Dedupe in `addContext` ([app.js](TeamsMeetingAgent/teamsoneBridge-main/public/app.js)).

**What happens:** When the translator is running, **two** hub connections exist on the page (the passive observer opened on load, and the translator's own). The bot **broadcasts** each `transcript` to all connections, so `addContext` is called twice for the same line. The guard only skips **consecutive** duplicates:

```javascript
if (state.transcript[state.transcript.length - 1] === line) return;
```

If the two connections' messages interleave with other lines (`obs:line1, obs:line2, xl:line1, xl:line2`), the repeats are **not** consecutive and slip through → the context contains duplicated lines, which biases the agents.

**When it bites:** Whenever the translator and the observer run together (the normal case after §2 "observe-on-load").

**Fix:** Only one path should feed context. Simplest: have `translator.js onTranscript` **not** call `addContext` (let the observer own context), or maintain a short recent-line set (e.g., last N normalized lines) in `addContext` instead of only comparing the immediate previous line.

---

## 3. AAD Speech token is fetched once and never refreshed (Medium)

**Where:** `SpeechService.CreateTranslationConfig` in [SpeechService.cs](TeamsMeetingAgent/src/Agent.Core/Media/SpeechService.cs):

```csharp
var token = new DefaultAzureCredential().GetToken(new TokenRequestContext(new[] { "https://cognitiveservices.azure.com/.default" }));
config.AuthorizationToken = $"aad#{_options.ResourceId}#{token.Token}";
```

**What happens:** When the bot authenticates to Speech via **Microsoft Entra (no key)**, the token is set **once** at recognizer creation and is **never refreshed**. AAD access tokens expire (typically ≤ 1 hour), after which the streaming recognizer fails and translation silently stops.

**When it bites:** Only if `Speech:Key` is **blank** (AAD path). If a Speech **key** is configured (the bot now also uses a key for the panel token), `CreateTranslationConfig` takes the key branch and this does not apply.

**Fix:** Pass a `TokenCredential` to the SDK if/when the translation-config overload supports it, or set up a periodic refresh of `recognizer.AuthorizationToken` (e.g., a timer every ~8 min that re-mints the token). Simplest for now: configure a **Speech key** so the key branch is used.

---

## 4. Server-side audio barge-in can truncate a sentence the client is queuing (Medium)

**Where:** `CallHandler.SpeakToAsync` in [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs):

```csharp
await pipe.Speech.SynthesizePcmStreamAsync(text, VoiceFor(targetLang), chunk =>
{
    if (_seq.TryGetValue(msi, out var latest) && seq < latest) return; // drop "stale" chunks
    ...
});
```

**What happens:** While a final's audio is still being synthesized, if the **next** utterance from the same speaker starts (bumping `_seq`), the remaining chunks of the **current** sentence are dropped server-side. But the **client** now plays audio as a **gapless FIFO queue** (it expects whole sentences), so the user hears a sentence **cut off mid-word** when speech is rapid.

**When it bites:** Fast back-to-back sentences (gaps shorter than synthesis time). With the 2 s idle finalizer, sentences are usually spaced enough to avoid it, so it's intermittent.

**Fix:** Decide on one policy. For "play everything in a queue" (current client design), **remove** the server-side `seq < latest` drop so each final's audio is sent in full; rely on the client queue (and its 20 s backlog cap) to order them. For true barge-in, keep the drop but have the client **stop** current playback on a newer `seq` instead of queuing — but that contradicts the requested queue behavior.

---

## 5. Jaccard dedupe can suppress distinct-but-similar sentences (Low–Medium)

**Where:** `CallHandler.Fanout` dedupe block + `Jaccard` in [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs) (`DuplicateJaccard = 0.6`, `DuplicateWindowMs = 8000`).

**What happens:** A final is dropped if its word-set overlaps the speaker's previous final by ≥ 60 % within 8 s. Two **genuinely different** sentences that share many words ("I am tired now", "I am still tired") can exceed 60 % overlap and be **wrongly suppressed**.

**When it bites:** Repetitive or short, similar utterances close together.

**Fix:** Raise the threshold (e.g., 0.75) and/or require a length-similarity check too (don't suppress if lengths differ by > ~40 %). Better long-term: rely on the silence-injection segmentation (item background) so duplicates are rare and this guard can be loosened.

---

## 6. Per-`seq` latency dictionaries grow unbounded within a call (Low)

**Where:** `_finalTicks` and `_audioRecorded` in [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs).

**What happens:** Both are keyed by the monotonically increasing `seq` and entries are **added per final/turn but never removed** during the call (they're freed only when the `CallHandler` is disposed at call end). Over a multi-hour meeting they accumulate one entry per utterance.

**When it bites:** Very long calls; impact is small (a few hundred tiny entries) but it is technically an unbounded-within-call growth.

**Fix:** Remove a turn's entries after audio completes (e.g., in `SpeakToAsync` after the final chunk, or prune `seq` older than the current minus a window).

---

## 7. Legacy (non-streaming) path never broadcasts transcript (Low)

**Where:** `CallHandler.OnRecognizedFromSpeaker` / `RouteTranslationAsync` in [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs).

**What happens:** Only the streaming `Fanout` broadcasts the `transcript` message. If `Features:StreamingTranslation` is **off** (REST fallback), no transcript is broadcast, so the agent context never fills and "observe-on-load" produces nothing.

**When it bites:** Only if the streaming feature flag is disabled (it is currently **on**).

**Fix:** Also broadcast a transcript in `RouteTranslationAsync`, or document that `StreamingTranslation` must stay on for the context feature.

---

## 8. `_lastRealAudioAt` not cleared on source-language change (Low / cosmetic)

**Where:** `CallHandler.OnPrefsChanged` teardown branch in [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs).

**What happens:** When the source language changes, all pipelines are disposed and several dictionaries cleared, but `_lastRealAudioAt` is not. The stale entries are harmless because `InjectSilenceIntoIdlePipelines` only iterates **live** `_pipelines`, but it's inconsistent with the other cleanups.

**Fix:** Add `_lastRealAudioAt.Clear();` next to the other `.Clear()` calls in that branch.

---

## 9. Notes / non-bugs verified during the scan

These were checked and are **not** bugs:

- **Ref-counted leave race** (`hub.Connected` vs `AllDisconnected`): the `lock(gate)` plus `_sockets.IsEmpty` ordering makes a new connection correctly cancel a pending leave. OK.
- **Silence frame sharing** (`static byte[] SilenceFrame`): `PushAudio` writes into the SDK's push stream which copies the bytes, so sharing one buffer across pipelines is safe. OK.
- **Hub identity pinning** (`UserIdPinned`): a client can't override a server-verified `userId`. OK.
- **Self-language echo**: `Fanout` skips when the translation equals the source text, so a user isn't read their own language back. OK.

---

## 10. Suggested fix priority

1. **#1** (multi-user audio) — required before demoing two-way translation with audio.
2. **#2** (duplicate context) — quick win, improves agent quality.
3. **#4** (audio truncation) — pick the queue-vs-barge-in policy and make client+server agree.
4. **#3** (token refresh) — only if running AAD on long calls; otherwise set a Speech key.
5. **#5, #6, #7, #8** — hardening; low urgency for a demo.
