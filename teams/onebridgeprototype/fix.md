---
title: Onebridge — Translator Fixes (latency, selection, English context)
description: Root-cause analysis and detailed, code-level fixes for three Translator issues — only the selected speaker should be heard, the meeting context must always be English transcription, and the translation is slow/buggy.
author: Onebridge Team
ms.date: 2026-06-25
ms.topic: how-to
keywords:
  - onebridge
  - translator
  - latency
  - bug fix
  - teams media bot
estimated_reading_time: 15
---

## 0. Summary of the three issues

| # | Symptom | Root cause | Fix |
|---|---------|-----------|-----|
| 1 | When I pick a user, my own (and others') transcript shows in the UI; I only want the selected user's translation | The bot **broadcasts the transcript to every connection** and the panel **renders it in the feed** | Stop rendering transcript in the feed; only render translated lines for the selected speaker (Fix B). Translation is already restricted to selected speakers (Fix C) |
| 2 | Meeting context is in Hindi | The transcript message carries the **source text** (the language spoken), so Hindi speech → Hindi context | Always produce an **English** transcription and feed *that* into the agent context (Fix D) |
| 3 | Translation is slow and very buggy | `seq` is incremented on **every partial and final**, which floods the feed with new lines and makes the bot **drop the final's audio** as "stale" the instant the next partial arrives | Make `seq` **per-turn**, not per-message (Fix A) |

All fixes are small and localized to two files:

- Bot: [CallHandler.cs](TeamsMeetingAgent/src/Agent.Teams/Bot/CallHandler.cs)
- Panel: [translator.js](TeamsMeetingAgent/teamsoneBridge-main/public/translator.js)

After editing the bot, it must be **rebuilt and redeployed to the VM** (self-contained, see §6). After editing the panel, **redeploy the SWA**.

---

## 1. Fix A — Per-turn `seq` (the main "slow & buggy" cause)

### Why it's broken

In `Fanout` (CallHandler.cs):

```csharp
var seq = _seq.AddOrUpdate(msi, 1, (_, v) => v + 1);  // runs for EVERY partial AND final
```

`Fanout` is called on **every** `TranslationRecognizing` (partial) and `TranslationRecognized` (final). So `seq` increases several times *within a single spoken sentence*. Two things break:

1. **Feed flood / no in-place update.** The panel keys each feed line by `speaker#seq` (`upsertFeedLine`). Because `seq` changes on every partial, each partial creates a *new* line instead of updating one — the feed fills with fragments.
2. **Audio is dropped as "stale."** `SpeakToAsync` streams the final's audio and guards each chunk with:

   ```csharp
   if (_seq.TryGetValue(msi, out var latest) && seq < latest) return; // "stale" -> drop
   ```

   The moment the speaker's *next* partial arrives, `_seq` increments past the final's `seq`, so the in-flight audio chunks are judged stale and **silently dropped**. Result: choppy, missing, or "slow" audio.

### The fix

A `seq` must identify a **turn** (one utterance), shared by all its partials and its final. It should increment only when a **new** turn begins.

**In CallHandler.cs**, add two trackers next to the existing `_seq` field:

```csharp
// Monotonic per-speaker sequence so the client can drop stale partials/audio (barge-in).
private readonly ConcurrentDictionary<uint, long> _seq = new();
// A "turn" = one utterance (its partials + final share a seq). Only a NEW turn bumps _seq.
private readonly ConcurrentDictionary<uint, long> _turnSeq = new();
private readonly ConcurrentDictionary<uint, bool> _turnActive = new();
```

Replace the per-message increment at the top of `Fanout`:

```csharp
// BEFORE
var seq = _seq.AddOrUpdate(msi, 1, (_, v) => v + 1);

// AFTER — one seq per turn; partials reuse it, the final closes the turn.
long seq;
if (_turnActive.TryGetValue(msi, out var active) && active)
{
    seq = _turnSeq[msi];
}
else
{
    seq = _seq.AddOrUpdate(msi, 1, (_, v) => v + 1);
    _turnSeq[msi] = seq;
    _turnActive[msi] = true;
}
if (isFinal)
{
    _turnActive[msi] = false; // next partial starts a fresh turn (and supersedes old audio)
}
```

No other change is needed: `SpeakToAsync`'s `seq < latest` guard now works correctly — within a turn `_seq` doesn't change (audio is never wrongly dropped), and the *next* utterance bumps `_seq`, which correctly barges-in over stale audio.

Also clear the trackers on teardown (in `OnPrefsChanged` where pipelines are disposed, and in `Dispose`):

```csharp
_pipelines.Clear();
_seq.Clear(); _turnSeq.Clear(); _turnActive.Clear();
```

### Panel side (already correct after Fix A)

With a stable per-turn `seq`, `upsertFeedLine(speaker, seq, text, isFinal)` in [translator.js](TeamsMeetingAgent/teamsoneBridge-main/public/translator.js) updates **one** line as partials stream and firms it up on final — no change required. The barge-in queue in `enqueueAudio` also starts working because audio for a turn keeps a single `seq`.

---

## 2. Fix B — Don't render the transcript in the UI feed

### Why it's broken

The bot broadcasts a `transcript` message to **all** connections (not just those who selected the speaker), and the panel renders it:

```javascript
// translator.js — onTranscript (current)
function onTranscript(msg) {
  if (!msg.text) return;
  const speaker = msg.speaker || "Speaker";
  upsertFeedLine(speaker, null, msg.text, true, "xl-transcript"); // <-- shows EVERYONE in the feed
  if (window.onebridge?.addContext) window.onebridge.addContext(`${speaker}: ${msg.text}`);
}
```

So you see your own speech and every other participant's speech in the feed, even when you picked one user.

### The fix

The transcript should feed the **agent context only** (invisible), never the visible feed. Remove the `upsertFeedLine` call:

```javascript
// translator.js — onTranscript (fixed)
function onTranscript(msg) {
  if (!msg.text) return;                       // omitted in incognito
  const speaker = msg.speaker || "Speaker";
  // Context only — do NOT render transcript in the feed. The feed shows only translated lines
  // for the speakers you selected.
  if (window.onebridge && typeof window.onebridge.addContext === "function") {
    window.onebridge.addContext(`${speaker}: ${msg.text}`);
  }
}
```

After this, the feed contains **only** `onTranslated` lines, which are sent **only** for the speakers you selected (`s.SpeakerIds.Contains(speakerId)` in `Fanout`). That satisfies "when I pick a user, only that user's translation appears."

> Optional stricter variant: if you also do not want non-selected speakers in the *context*, gate the transcript broadcast by selection. But for meeting notes/agents you usually want the whole conversation in context, so keep broadcasting the transcript for context while keeping it out of the visible feed.

---

## 3. Fix C — Only the selected user is heard/translated

This already works: in `Fanout`, translated text and neural audio are sent **only** for sessions whose `SpeakerIds` contains the speaker:

```csharp
foreach (var s in _registry.Sessions)
{
    if (!s.SpeakerIds.Contains(speakerId)) continue;   // non-selected speakers are skipped
    ...
}
```

So after Fix B (transcript out of the feed), picking a user means you **see and hear only that user's translation**. 

Two clarifications:

- **Overlay mode** (the default) keeps the meeting's *live* audio on, so you still *hear the room* in addition to the translation. If you want to hear **only** the translated voice and nothing else, switch to **Private Interpreter** mode (it mutes incoming meeting audio).
- Selecting multiple users translates each of them; selecting one restricts to that one.

---

## 4. Fix D — Meeting context must always be English

### Why it's broken

The transcript message carries the **source** recognized text:

```csharp
// Fanout (current) — sends the spoken language (e.g. Hindi)
_ = _hub.BroadcastAsync(new {
    type = "transcript",
    speaker = speakerName,
    text = _incognito.RedactContent(anyIncognito, sourceText),   // <-- Hindi
    ts = ...
});
```

So Hindi speech puts Hindi into the agent context.

### The fix

Always compute an **English** translation and broadcast *that* as the transcript. The streaming `TranslationRecognizer` can emit multiple target languages at once, so we make English always available.

**Step 1 — always include English as a target language.** In `CurrentTargetLanguages`:

```csharp
private IReadOnlyCollection<string> CurrentTargetLanguages()
{
    var set = _registry.Sessions
        .Select(s => s.TargetLang)
        .Where(t => !string.IsNullOrWhiteSpace(t))
        .ToHashSet(StringComparer.OrdinalIgnoreCase);
    set.Add("en");   // always have English for the agent context/transcript
    return set;
}
```

(Existing recognizers also get `en` added live via `AddTranslationTargetLanguage` in `OnPrefsChanged`, which already iterates `CurrentTargetLanguages()`.)

**Step 2 — broadcast the English text as the transcript.** In `Fanout`, replace the transcript block:

```csharp
if (isFinal && _flags.LiveTranscriptToAgents)
{
    // Always English for the agent context. Fall back to source text only if "en" is unavailable
    // (e.g. the speaker already spoke English).
    var englishText = translations.TryGetValue("en", out var en) && !string.IsNullOrWhiteSpace(en)
        ? en
        : sourceText;
    _ = _hub.BroadcastAsync(new
    {
        type = "transcript",
        speaker = speakerName,
        text = _incognito.RedactContent(anyIncognito, englishText),
        ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
    });
}
```

Now the agent context is always English, regardless of the spoken language or the user's chosen target language.

> Note: `ShortCode("en")` is `"en"`, and the Translator returns the target keyed by the short code, so `translations["en"]` is the right lookup.

---

## 5. Fix E — Make it faster and less buggy (latency)

Beyond Fix A (which removes the dropped-audio bug), these reduce real latency:

1. **Pin the speaking language.** When "Speaking language (from)" is left on **Auto-detect**, the recognizer runs continuous language identification across up to 10 candidates, which is slower and can mis-route. Tell the user to select the actual spoken language (e.g. **Hindi**). In code this already pins the recognizer:

   ```csharp
   var pinned = !string.Equals(lang, "auto", StringComparison.OrdinalIgnoreCase);
   _ = speech.StartTranslationFromPushStreamAsync(pinned ? lang : null, CurrentTargetLanguages());
   ```

   Optional: trim `Speech:CandidateLanguages` in [appsettings.json](TeamsMeetingAgent/src/Agent.Core/appsettings.json) to just the languages you actually expect (e.g. `["hi-IN","en-US"]`) so auto-detect is faster when used.

2. **Keep the short end-of-turn timeout.** `Speech:SilenceTimeoutMs` is already `600`. Lower (e.g. `400`) trades accuracy for speed if needed.

3. **Synthesize audio only on finals** (already the case) so partials stay text-only and cheap.

4. **Co-locate Speech with the bot region.** The Speech resource (`onebridge-speech`) is in Southeast Asia with the VM — good. Keep Translator/Speech in the bot's region to avoid cross-region round trips.

5. **Verify per-stage latency** with the `Onebridge` meter (histograms `onebridge.translate.partial_to_final.ms`, `onebridge.tts.final_to_first_audio.ms`). If `final_to_first_audio` is high, it's TTS; if `partial_to_final` is high, it's STT/segmentation.

---

## 6. How to apply and redeploy

### 6.1 Bot (CallHandler.cs) — rebuild + redeploy to the VM

The VM runs a **self-contained** build (it only has .NET 6 installed). Republish self-contained, then redeploy via the existing flow:

```pwsh
cd C:\Users\t-vchundu\hackathon\onebridgeprototype
Remove-Item .deploy\app -Recurse -Force
dotnet publish TeamsMeetingAgent\src\Agent.Teams\Agent.Teams.csproj -c Release -r win-x64 --self-contained true -o .deploy\app
Remove-Item .deploy\app.zip -Force
Compress-Archive -Path .deploy\app\* -DestinationPath .deploy\app.zip -Force
pwsh -NoProfile -ExecutionPolicy Bypass -File .deploy\drive.ps1   # uploads + Run Command redeploy
```

`drive.ps1` uploads `app.zip` to `onebridge340529`, mints a SAS, runs `vm-redeploy.ps1` (preserving the live `appsettings.json`), merges the feature flags, and restarts the `OneBridgeAgent` task. Verify:

```pwsh
Invoke-WebRequest -UseBasicParsing https://onebridgebot8670.southeastasia.cloudapp.azure.com/healthz
# -> {"status":"ok","activeCalls":...}
```

### 6.2 Panel (translator.js) — redeploy the SWA

```pwsh
cd C:\Users\t-vchundu\hackathon\onebridgeprototype\TeamsMeetingAgent\teamsoneBridge-main
$env:SWA_CLI_DEPLOYMENT_TOKEN = (az staticwebapp secrets list -n onebridge-swa -g onebridge-rg --query "properties.apiKey" -o tsv)
npx -y @azure/static-web-apps-cli deploy ./public --api-location ./api --api-language node --api-version 20 --env production
```

(No manifest change, so no need to re-upload the Teams package — just refresh the tab in the meeting.)

---

## 7. Verification checklist

- [ ] Pick one speaker → the feed shows **only that speaker's translated** lines (no transcript, no other speakers).
- [ ] One spoken sentence updates **one** feed line (partials firm up in place), not many fragments.
- [ ] Translated **audio plays smoothly** end-to-end (no choppy/dropped audio).
- [ ] Open an agent (e.g. **Notes**) → the meeting context it uses is **English**, even when the speaker spoke Hindi.
- [ ] Selecting the actual spoken language (Hindi) is noticeably faster than Auto-detect.
- [ ] `/healthz` on the bot returns ok; SWA `/api/config` shows the flags on.

---

## 8. Root-cause recap (one paragraph)

The translator felt slow and buggy mainly because the per-speaker `seq` was bumped on every partial **and** final, so the bot discarded each utterance's audio as "stale" the moment the next partial arrived, and the panel drew a new feed line per partial. Making `seq` identify a **turn** (shared by its partials and final) fixes both the dropped audio and the feed flood. Separately, the transcript was broadcast to everyone in the **spoken** language and rendered in the feed — removing it from the feed (context-only) fixes the "I see my own/others' transcript" problem, and broadcasting the always-available **English** translation as the transcript keeps the agent context in English.
