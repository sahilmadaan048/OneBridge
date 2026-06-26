using System.Collections.Concurrent;
using System.Diagnostics;
using Microsoft.Extensions.Options;
using Microsoft.Graph.Communications.Calls;
using Microsoft.Graph.Communications.Calls.Media;
using Microsoft.Graph.Communications.Resources;
using Microsoft.Skype.Bots.Media;
using TeamsMeetingAgent.AI;
using TeamsMeetingAgent.Configuration;
using TeamsMeetingAgent.Diagnostics;
using TeamsMeetingAgent.Media;
using TeamsMeetingAgent.Realtime;

namespace TeamsMeetingAgent.Bot;

/// <summary>
/// Owns a single joined call: receives inbound audio, transcribes it, detects when the user
/// addresses the agent (wake word), asks the assistant, and speaks the answer back into the call.
/// </summary>
public sealed class CallHandler : IDisposable
{
    private const int RollingContextChars = 4000;

    private readonly ICall _call;
    private readonly IServiceProvider _services;
    private readonly IAudioSocket _audioSocket;
    private readonly ILogger<CallHandler> _logger;
    private readonly ActivityLog _activity;
    private readonly RealtimeHub _hub;
    private readonly TranslatorSessionRegistry _registry;
    private readonly TranslationService _translation;
    private readonly FeatureFlags _flags;
    private readonly SpeechOptions _speechOptions;
    private readonly IncognitoPolicy _incognito;
    private readonly LatencyMetrics _metrics;

    // One speech pipeline per participant (keyed by media-source id / MSI). With unmixed meeting
    // audio each speaker's audio arrives on its own stream, so attribution is exact rather than a
    // dominant-speaker guess.
    private readonly ConcurrentDictionary<uint, SpeakerPipeline> _pipelines = new();
    // Monotonic per-speaker sequence so the client can drop stale partials/audio (barge-in).
    private readonly ConcurrentDictionary<uint, long> _seq = new();
    // A "turn" = one utterance (its partials + final share a seq). Only a NEW turn bumps _seq.
    private readonly ConcurrentDictionary<uint, long> _turnSeq = new();
    private readonly ConcurrentDictionary<uint, bool> _turnActive = new();
    // With unmixed per-speaker audio, frames stop when a speaker pauses, so Azure Speech often never
    // emits a final. We force a final when partials go idle: store the last partial and a per-speaker
    // timer; on idle we synthesize the final ourselves. _lastFinalSrc dedupes against a late SDK final.
    private readonly ConcurrentDictionary<uint, (string Src, IReadOnlyDictionary<string, string> Tr)> _lastPartial = new();
    private readonly ConcurrentDictionary<uint, Timer> _finalizeTimers = new();
    private readonly ConcurrentDictionary<uint, string> _lastFinalSrc = new();
    // Near-duplicate suppression keyed by SPEAKER identity (catches force-final vs SDK-final, and the
    // same voice arriving on two media streams / echo). Stores normalized word tokens + a timestamp.
    private readonly ConcurrentDictionary<string, (HashSet<string> Tokens, long Ticks)> _lastFinalBySpeaker = new(StringComparer.OrdinalIgnoreCase);
    // After a force-finalize, ignore the SDK's own (late) final for this speaker for a short window
    // so the same utterance isn't translated/spoken twice.
    private readonly ConcurrentDictionary<uint, long> _suppressSdkFinalUntil = new();
    private const int FinalizeIdleMs = 2000;
    private const int SuppressSdkFinalMs = 2500;
    private const int DuplicateWindowMs = 8000;
    private const double DuplicateJaccard = 0.82;
    // Don't treat utterances of very different length as duplicates even if word overlap is high.
    private const double DuplicateLengthRatio = 0.6;
    // Latency stamps (content-free): first-partial per speaker, final per seq, first-audio guard.
    private readonly ConcurrentDictionary<uint, long> _firstPartialTicks = new();
    private readonly ConcurrentDictionary<long, long> _finalTicks = new();
    private readonly ConcurrentDictionary<long, byte> _audioRecorded = new();
    // When real audio last arrived per speaker. During pauses we inject silence so Azure Speech sees
    // the gap and segments normally (one clean final per sentence) instead of growing one giant turn.
    private readonly ConcurrentDictionary<uint, long> _lastRealAudioAt = new();
    private static readonly byte[] SilenceFrame = new byte[3200]; // 100 ms @ 16 kHz/16-bit mono
    private readonly Timer _silenceTimer;
    // Source (speaking) language is per-SPEAKER, not per-call: each speaker's recognizer is pinned
    // to the language chosen by the session(s) that selected that speaker (or auto-detected). This
    // lets a mixed-language meeting work (e.g. one speaker pinned to German, another to Hindi).
    // Records the language each live pipeline was created with so we only recreate the ones whose
    // chosen language actually changed.
    private readonly ConcurrentDictionary<uint, string> _pipelineLang = new();

    // ---- In-meeting voice agent ("hey onebridge") ------------------------------------------------
    private readonly IAssistantService _assistant;
    private readonly System.Text.StringBuilder _meetingContext = new();
    private SpeechService? _agentSpeech;
    private volatile bool _agentBusy;
    private long _botSpeakingUntil; // Stopwatch ticks: ignore wake detection while the bot is talking
    private int _greeted; // 0 until the bot has spoken its one-time "ready" greeting
    // Longest phrase first so we strip the whole wake phrase before the question.
    private static readonly string[] WakePhrases = { "hey onebridge", "hey one bridge", "hey atlas", "onebridge", "one bridge", "atlas" };

    public CallHandler(ICall call, IServiceProvider services)
    {
        _call = call;
        _services = services;
        _logger = services.GetRequiredService<ILogger<CallHandler>>();
        _activity = services.GetRequiredService<ActivityLog>();
        _hub = services.GetRequiredService<RealtimeHub>();
        _registry = services.GetRequiredService<TranslatorSessionRegistry>();
        _translation = services.GetRequiredService<TranslationService>();
        _flags = services.GetRequiredService<IOptions<FeatureFlags>>().Value;
        _speechOptions = services.GetRequiredService<IOptions<SpeechOptions>>().Value;
        _incognito = services.GetRequiredService<IncognitoPolicy>();
        _metrics = services.GetRequiredService<LatencyMetrics>();
        _assistant = services.GetRequiredService<IAssistantService>();

        _audioSocket = call.GetLocalMediaSession().AudioSocket;
        _audioSocket.AudioMediaReceived += OnAudioMediaReceived;
        _call.Participants.OnUpdated += OnParticipantsUpdated;
        _hub.RosterProvider = GetRoster;
        _hub.PrefsChanged += OnPrefsChanged;
        // Feed silence into idle recognizers every 100 ms so the SDK segments on pauses.
        _silenceTimer = new Timer(_ => InjectSilenceIntoIdlePipelines(), null, 100, 100);

        _logger.LogInformation("CallHandler started for call {CallId}", call.Id);
        _activity.Add("call", $"joined meeting (call {call.Id})");
    }

    private sealed class SpeakerPipeline : IDisposable
    {
        public required SpeechService Speech { get; init; }
        public void Dispose() => Speech.Dispose();
    }

    /// <summary>Inbound meeting audio. With unmixed audio enabled, each frame carries one or more
    /// per-participant buffers tagged with the active speaker's media-source id (MSI); we route each
    /// to that participant's own recognizer so attribution is exact.</summary>
    private void OnAudioMediaReceived(object? sender, AudioMediaReceivedEventArgs e)
    {
        try
        {
            // One-time spoken confirmation once media is flowing (proves outbound audio works).
            if (Interlocked.Exchange(ref _greeted, 1) == 0)
            {
                _ = SpeakReadyGreetingAsync();
            }

            var unmixed = e.Buffer.UnmixedAudioBuffers;
            if (unmixed is { Length: > 0 })
            {
                foreach (var ub in unmixed)
                {
                    var len = (int)ub.Length;
                    if (len <= 0) continue;
                    var pcm = new byte[len];
                    System.Runtime.InteropServices.Marshal.Copy(ub.Data, pcm, 0, len);
                    GetPipeline(ub.ActiveSpeakerId).Speech.PushAudio(pcm);
                    _lastRealAudioAt[ub.ActiveSpeakerId] = Stopwatch.GetTimestamp();
                }
            }
            else
            {
                // Fallback: no unmixed audio available -> single mixed recognizer (MSI 0).
                var len = (int)e.Buffer.Length;
                var pcm = new byte[len];
                System.Runtime.InteropServices.Marshal.Copy(e.Buffer.Data, pcm, 0, len);
                GetPipeline(0).Speech.PushAudio(pcm);
                _lastRealAudioAt[0] = Stopwatch.GetTimestamp();
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to forward inbound audio");
        }
        finally
        {
            e.Buffer.Dispose();
        }
    }

    /// <summary>During pauses, feed a short silence frame into recognizers that recently had real
    /// audio so Azure Speech detects the gap and segments the utterance (emitting one clean final).
    /// Bounded to ~2.5 s after the last real audio so we don't feed silence to fully idle speakers.</summary>
    private void InjectSilenceIntoIdlePipelines()
    {
        var now = Stopwatch.GetTimestamp();
        foreach (var kv in _pipelines)
        {
            if (!_lastRealAudioAt.TryGetValue(kv.Key, out var last)) continue;
            var idleMs = (now - last) * 1000.0 / Stopwatch.Frequency;
            if (idleMs >= 120 && idleMs <= 2500)
            {
                try { kv.Value.Speech.PushAudio(SilenceFrame); } catch { /* recognizer recycling */ }
            }
        }
    }

    /// <summary>Lazily create a dedicated recognizer for one participant's audio stream.</summary>
    private SpeakerPipeline GetPipeline(uint msi)
    {
        return _pipelines.GetOrAdd(msi, m =>
        {
            var speech = ActivatorUtilities.CreateInstance<SpeechService>(_services);
            var (speakerId, _) = ResolveParticipantByMsi(m);
            var lang = SourceLangForSpeaker(speakerId);
            _pipelineLang[m] = lang;
            var pinned = !string.Equals(lang, "auto", StringComparison.OrdinalIgnoreCase);

            if (_flags.StreamingTranslation &&
                string.Equals(_speechOptions.TranslationMode, "recognizer", StringComparison.OrdinalIgnoreCase))
            {
                // Fused STT + translation: one streaming session emits partial + final translations.
                speech.TranslationRecognizing += (src, partials) =>
                {
                    _lastPartial[m] = (src, partials);
                    Fanout(m, src, partials, isFinal: false);
                    ResetFinalizeTimer(m);
                };
                speech.TranslationRecognized += (src, partials) =>
                {
                    CancelFinalizeTimer(m);
                    _lastPartial.TryRemove(m, out _);
                    // If we just force-finalized this utterance, skip the SDK's late duplicate final.
                    if (_suppressSdkFinalUntil.TryGetValue(m, out var until) && Stopwatch.GetTimestamp() < until)
                    {
                        _suppressSdkFinalUntil.TryRemove(m, out _);
                        return;
                    }
                    Fanout(m, src, partials, isFinal: true);
                };
                _ = speech.StartTranslationFromPushStreamAsync(pinned ? lang : null, CurrentTargetLanguages());
            }
            else
            {
                // Legacy: STT only, then a separate Translator REST call in RouteTranslationAsync.
                speech.Recognized += text => OnRecognizedFromSpeaker(text, m);
                _ = speech.StartFromPushStreamAsync(pinned ? lang : null);
            }
            return new SpeakerPipeline { Speech = speech };
        });
    }

    /// <summary>Union of every target language currently requested across active sessions, plus
    /// English (always available for the agent context/transcript).</summary>
    private IReadOnlyCollection<string> CurrentTargetLanguages()
    {
        var set = _registry.Sessions
            .Select(s => s.TargetLang)
            .Where(t => !string.IsNullOrWhiteSpace(t))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        set.Add("en");
        return set;
    }

    /// <summary>(Re)start the per-speaker idle timer that forces a final when partials stop arriving.</summary>
    private void ResetFinalizeTimer(uint msi)
    {
        _finalizeTimers.AddOrUpdate(msi,
            _ => new Timer(_ => ForceFinalize(msi), null, FinalizeIdleMs, Timeout.Infinite),
            (_, existing) => { try { existing.Change(FinalizeIdleMs, Timeout.Infinite); } catch { /* disposed */ } return existing; });
    }

    private void CancelFinalizeTimer(uint msi)
    {
        if (_finalizeTimers.TryRemove(msi, out var t)) t.Dispose();
    }

    /// <summary>Partials went idle: synthesize the final ourselves from the last partial.</summary>
    private void ForceFinalize(uint msi)
    {
        CancelFinalizeTimer(msi);
        if (_lastPartial.TryRemove(msi, out var lp) && !string.IsNullOrWhiteSpace(lp.Src))
        {
            // Suppress the SDK's own late final for this speaker so we don't translate it twice.
            _suppressSdkFinalUntil[msi] = Stopwatch.GetTimestamp() + (long)(SuppressSdkFinalMs / 1000.0 * Stopwatch.Frequency);
            Fanout(msi, lp.Src, lp.Tr, isFinal: true);
        }
    }

    /// <summary>When preferences change, recreate only the pipelines whose chosen source language
    /// changed (per speaker), so a mixed-language meeting can pin each speaker independently. Newly
    /// requested target languages are added to the remaining running recognizers in place.</summary>
    private void OnPrefsChanged()
    {
        foreach (var kv in _pipelines.ToArray())
        {
            var msi = kv.Key;
            var (speakerId, _) = ResolveParticipantByMsi(msi);
            var desired = SourceLangForSpeaker(speakerId);
            var current = _pipelineLang.TryGetValue(msi, out var c) ? c : "auto";
            if (string.Equals(desired, current, StringComparison.OrdinalIgnoreCase)) continue;

            // This speaker's source language changed: drop its pipeline + per-speaker state so the
            // next audio frame recreates it pinned to the new language. Other speakers are untouched.
            if (_pipelines.TryRemove(msi, out var pipe)) pipe.Dispose();
            _pipelineLang.TryRemove(msi, out _);
            if (_finalizeTimers.TryRemove(msi, out var t)) t.Dispose();
            _lastPartial.TryRemove(msi, out _);
            _lastFinalSrc.TryRemove(msi, out _);
            _suppressSdkFinalUntil.TryRemove(msi, out _);
            _lastRealAudioAt.TryRemove(msi, out _);
            _seq.TryRemove(msi, out _);
            _turnSeq.TryRemove(msi, out _);
            _turnActive.TryRemove(msi, out _);
            if (speakerId is not null) _lastFinalBySpeaker.TryRemove(speakerId, out _);
            _activity.Add("cfg", $"source language [{speakerId ?? "?"}] = {desired}");
        }

        // Source languages unchanged for the rest: keep recognizers warm and just add new targets.
        if (_flags.StreamingTranslation)
        {
            foreach (var lang in CurrentTargetLanguages())
            {
                foreach (var pipe in _pipelines.Values) pipe.Speech.AddTranslationTargetLanguage(lang);
            }
        }
    }

    /// <summary>The source (speaking) language pinned for a speaker: the first non-auto SourceLang
    /// among the sessions that selected this speaker, or "auto" for continuous language ID.</summary>
    private string SourceLangForSpeaker(string? speakerId)
    {
        if (speakerId is null) return "auto";
        var pinned = _registry.Sessions
            .Where(s => s.SpeakerIds.Contains(speakerId))
            .Select(s => s.SourceLang)
            .FirstOrDefault(l => !string.IsNullOrWhiteSpace(l) && !l.Equals("auto", StringComparison.OrdinalIgnoreCase));
        return string.IsNullOrWhiteSpace(pinned) ? "auto" : pinned!;
    }

    /// <summary>A final utterance from a specific participant's stream. We know the MSI, so
    /// attribution is exact: resolve the identity and route a private translation to each
    /// subscribed user who selected that speaker.</summary>
    private void OnRecognizedFromSpeaker(string text, uint msi)
    {
        if (string.IsNullOrWhiteSpace(text)) return;

        var (speakerId, speakerName) = ResolveParticipantByMsi(msi);
        if (speakerId is null) return; // unknown / transient stream

        var anyIncognito = _registry.Sessions.Any(s => s.Incognito);
        if (!anyIncognito)
        {
            _activity.Add("heard", $"{speakerName}: {text}");
        }

        _ = RouteTranslationAsync(text, speakerId, speakerName);
    }

    /// <summary>Translate one utterance into each subscribing user's language and deliver it
    /// privately over the hub. Translation per target language is computed once and reused.</summary>
    private async Task RouteTranslationAsync(string text, string? speakerId, string speakerName)
    {
        var sessions = _registry.Sessions;
        if (sessions.Count == 0 || speakerId is null) return;

        var cache = new Dictionary<string, (string Translated, string From)>(StringComparer.OrdinalIgnoreCase);
        foreach (var s in sessions)
        {
            if (!s.SpeakerIds.Contains(speakerId)) continue;
            if (!cache.TryGetValue(s.TargetLang, out var tr))
            {
                tr = await _translation.TranslateAsync(text, s.TargetLang);
                cache[s.TargetLang] = tr;
            }

            // Skip when there is nothing to translate (source already equals the target language),
            // so the user never hears their own / same-language speech echoed back.
            var sameLang = string.Equals(tr.From, s.TargetLang, StringComparison.OrdinalIgnoreCase)
                || string.Equals(tr.From.Split('-')[0], s.TargetLang.Split('-')[0], StringComparison.OrdinalIgnoreCase)
                || string.Equals(tr.Translated.Trim(), text.Trim(), StringComparison.OrdinalIgnoreCase);
            if (sameLang) continue;

            if (!s.Incognito)
            {
                _activity.Add("xlate", $"[{speakerName}] {tr.From}->{s.TargetLang}: {tr.Translated}");
            }
            await _hub.SendToAsync(s.ConnectionId, new
            {
                type = "translated",
                speaker = speakerName,
                original = s.Incognito ? null : text,
                translated = tr.Translated,
                lang = s.TargetLang
            });
        }
    }

    /// <summary>Streaming-translation hot path. For each subscribed user who selected this speaker,
    /// deliver the partial/final translation (keyed by target language) and, on finals, optionally
    /// stream neural audio. Every payload carries a monotonic per-speaker <c>seq</c> so the client
    /// can drop stale output (barge-in). A content transcript is also broadcast for the agents.</summary>
    private void Fanout(uint msi, string sourceText, IReadOnlyDictionary<string, string> translations, bool isFinal)
    {
        if (string.IsNullOrWhiteSpace(sourceText)) return;

        var (speakerId, speakerName) = ResolveParticipantByMsi(msi);
        if (speakerId is null) return; // unknown / transient stream

        // Dedupe finals: skip a near-duplicate of this speaker's previous final (handles the
        // force-finalizer vs the SDK's own late final, and the same voice on two streams / echo).
        if (isFinal)
        {
            var tokens = Tokenize(sourceText);
            var now = Stopwatch.GetTimestamp();
            if (_lastFinalBySpeaker.TryGetValue(speakerId, out var last))
            {
                var ageMs = (now - last.Ticks) * 1000.0 / Stopwatch.Frequency;
                var lenRatio = Math.Min(last.Tokens.Count, tokens.Count) /
                    (double)Math.Max(1, Math.Max(last.Tokens.Count, tokens.Count));
                if (ageMs < DuplicateWindowMs
                    && lenRatio >= DuplicateLengthRatio
                    && Jaccard(last.Tokens, tokens) >= DuplicateJaccard)
                {
                    return; // near-duplicate utterance
                }
            }
            _lastFinalBySpeaker[speakerId] = (tokens, now);
        }

        // One seq per turn: partials reuse it; the final closes the turn. The next utterance bumps
        // _seq, which lets the client barge-in over stale audio without dropping the current turn.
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
        if (isFinal) _turnActive[msi] = false;

        var anyIncognito = _registry.Sessions.Any(s => s.Incognito);

        // P4-T4: content-free latency stamps. First partial of a turn starts the clock; final stops it.
        if (!isFinal)
        {
            _firstPartialTicks.TryAdd(msi, Stopwatch.GetTimestamp());
        }
        else
        {
            if (_firstPartialTicks.TryRemove(msi, out var startTicks))
            {
                _metrics.RecordPartialToFinal(ElapsedMs(startTicks));
            }
            _finalTicks[seq] = Stopwatch.GetTimestamp();
            _metrics.CountTranslated();
        }

        if (isFinal && _incognito.AllowContentLogging(anyIncognito))
        {
            _activity.Add("heard", $"{speakerName}: {sourceText}");
        }

        // P2-T2: broadcast the live transcript (finals only) so panels can feed the agent context.
        // Always in English so the agent context stays English regardless of the spoken/target language.
        if (isFinal && _flags.LiveTranscriptToAgents)
        {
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

        // In-meeting voice agent: keep a rolling English context and answer "hey onebridge ...".
        if (isFinal)
        {
            var english = translations.TryGetValue("en", out var en3) && !string.IsNullOrWhiteSpace(en3)
                ? en3
                : sourceText;
            AppendContext(speakerName, english);
            TryHandleWakeWord(english);
        }

        foreach (var s in _registry.Sessions)
        {
            if (!s.SpeakerIds.Contains(speakerId)) continue;
            if (!translations.TryGetValue(ShortCode(s.TargetLang), out var translated) || string.IsNullOrWhiteSpace(translated))
            {
                continue;
            }
            // Suppress same-language echo (the translation equals the source text).
            if (string.Equals(translated.Trim(), sourceText.Trim(), StringComparison.OrdinalIgnoreCase)) continue;

            if (isFinal && _incognito.AllowContentLogging(s.Incognito))
            {
                _activity.Add("xlate", $"[{speakerName}] ->{s.TargetLang}: {translated}");
            }

            _ = _hub.SendToAsync(s.ConnectionId, new
            {
                type = "translated",
                seq,
                isFinal,
                speaker = speakerName,
                original = _incognito.RedactContent(s.Incognito, sourceText),
                translated,
                lang = s.TargetLang
            });

            // P1-T4: stream neural audio on finals when enabled and the user wants spoken delivery.
            if (isFinal && _flags.BotNeuralAudio && WantsAudio(s))
            {
                _ = SpeakToAsync(msi, s.ConnectionId, seq, translated, s.TargetLang, speakerName);
            }
        }
    }

    /// <summary>Elapsed milliseconds since a Stopwatch timestamp.</summary>
    private static double ElapsedMs(long startTicks) =>
        (Stopwatch.GetTimestamp() - startTicks) * 1000.0 / Stopwatch.Frequency;

    // ---- In-meeting voice agent ("hey onebridge") ----------------------------------------------

    /// <summary>Append a line to the rolling English meeting context that grounds agent answers.</summary>
    private void AppendContext(string speaker, string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return;
        lock (_meetingContext)
        {
            _meetingContext.Append(speaker).Append(": ").Append(text).Append('\n');
            if (_meetingContext.Length > RollingContextChars)
                _meetingContext.Remove(0, _meetingContext.Length - RollingContextChars);
        }
    }

    /// <summary>If a final line contains the wake phrase, answer the question that follows it.</summary>
    private void TryHandleWakeWord(string englishText)
    {
        if (_agentBusy || Stopwatch.GetTimestamp() < _botSpeakingUntil) return; // busy or self-echo
        var end = MatchWake(englishText);
        if (end < 0) return;
        var question = englishText[end..].TrimStart(' ', ',', '.', '!', '?', ':').Trim();
        if (string.IsNullOrWhiteSpace(question)) return;
        _ = HandleAgentQuestionAsync(question);
    }

    /// <summary>Index just past the wake phrase in <paramref name="text"/>, or -1 if absent.</summary>
    private static int MatchWake(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return -1;
        var lower = text.ToLowerInvariant();
        foreach (var w in WakePhrases)
        {
            var i = lower.IndexOf(w, StringComparison.Ordinal);
            if (i >= 0) return i + w.Length;
        }
        return -1;
    }

    /// <summary>Public entry for the panel "ask the meeting" button.</summary>
    public Task SpeakAgentAnswerAsync(string question) => HandleAgentQuestionAsync(question);

    /// <summary>Speak a one-time "ready" greeting into the meeting so outbound audio is verifiable.</summary>
    private async Task SpeakReadyGreetingAsync()
    {
        try
        {
            await Task.Delay(1500); // let the send channel fully establish
            _agentSpeech ??= ActivatorUtilities.CreateInstance<SpeechService>(_services);
            var pcm = await _agentSpeech.SynthesizePcmAsync("Onebridge is ready. Say, hey atlas, to ask me anything.");
            if (pcm.Length == 0) return;
            _botSpeakingUntil = Stopwatch.GetTimestamp() + (long)((pcm.Length / 32000.0 + 1.5) * Stopwatch.Frequency);
            await SpeakIntoMeetingAsync(pcm);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Ready greeting failed");
        }
    }

    /// <summary>Ask the assistant and speak its answer aloud into the meeting for everyone.</summary>
    private async Task HandleAgentQuestionAsync(string question)
    {
        if (_agentBusy || string.IsNullOrWhiteSpace(question)) return;
        _agentBusy = true;
        try
        {
            _activity.Add("agent", $"Q: {question}");
            string context;
            lock (_meetingContext) context = _meetingContext.ToString();
            var answer = await _assistant.AnswerAsync(question, context);
            if (string.IsNullOrWhiteSpace(answer)) return;
            _activity.Add("agent", $"A: {answer}");

            _agentSpeech ??= ActivatorUtilities.CreateInstance<SpeechService>(_services);
            var pcm = await _agentSpeech.SynthesizePcmAsync(answer);
            if (pcm.Length == 0) return;

            // Suppress self-trigger for the duration of playback (+margin): 16 kHz/16-bit mono = 32 kB/s.
            var speakSecs = pcm.Length / 32000.0 + 1.5;
            _botSpeakingUntil = Stopwatch.GetTimestamp() + (long)(speakSecs * Stopwatch.Frequency);

            // Surface the answer in the panels too.
            _ = _hub.BroadcastAsync(new
            {
                type = "agent",
                speaker = "Onebridge",
                text = answer,
                ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            });

            await SpeakIntoMeetingAsync(pcm);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "In-meeting agent answer failed");
        }
        finally
        {
            _agentBusy = false;
        }
    }

    /// <summary>Stream raw 16 kHz/16-bit/mono PCM into the meeting as paced 20 ms frames.</summary>
    private async Task SpeakIntoMeetingAsync(byte[] pcm)
    {
        const int frameBytes = 640;       // 20 ms @ 16 kHz / 16-bit / mono
        const long frameTicks = 200_000;  // 20 ms in 100-ns ticks
        var baseTs = DateTime.Now.Ticks;
        var buffers = new List<OutboundAudioFrame>(pcm.Length / frameBytes + 1);
        try
        {
            for (int offset = 0, i = 0; offset < pcm.Length; offset += frameBytes, i++)
            {
                var len = Math.Min(frameBytes, pcm.Length - offset);
                var frame = new byte[frameBytes]; // zero-padded tail => trailing silence
                Buffer.BlockCopy(pcm, offset, frame, 0, len);
                var buf = new OutboundAudioFrame(frame, baseTs + i * frameTicks);
                buffers.Add(buf);
                try { _audioSocket.Send(buf); }
                catch (Exception ex) { _logger.LogDebug(ex, "Audio frame send failed"); }
                await Task.Delay(20);
            }
        }
        finally
        {
            // Give the platform time to consume the frames, then free the native memory.
            _ = Task.Run(async () => { await Task.Delay(2000); foreach (var b in buffers) b.Dispose(); });
        }
    }

    /// <summary>Synthesize the translated final on the bot and stream PCM chunks to one user.</summary>
    private async Task SpeakToAsync(uint msi, string connectionId, long seq, string text, string targetLang, string speakerName)
    {
        try
        {
            if (!_pipelines.TryGetValue(msi, out var pipe)) return;
            await pipe.Speech.SynthesizePcmStreamAsync(text, VoiceFor(targetLang), chunk =>
            {
                // Note: we intentionally do NOT drop chunks for a newer turn here. The client plays
                // audio as a gapless FIFO queue (one whole sentence after another), so dropping the
                // tail of an in-flight sentence would clip words. Ordering is handled client-side.
                // P4-T4: record final->first-audio latency once per turn (content-free).
                if (_audioRecorded.TryAdd(seq, 1))
                {
                    if (_finalTicks.TryGetValue(seq, out var ft))
                    {
                        _metrics.RecordFinalToFirstAudio(ElapsedMs(ft));
                    }
                    _metrics.CountAudioTurn();
                }
                _ = _hub.SendToAsync(connectionId, new
                {
                    type = "audio",
                    seq,
                    speaker = speakerName,
                    lang = targetLang,
                    audioBase64 = Convert.ToBase64String(chunk)
                });
            });
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Bot TTS failed for {Conn}", connectionId);
        }
    }

    private static bool WantsAudio(TranslatorSession s) => true; // delivery preference reserved for future per-session opt-in

    private static string ShortCode(string lang) =>
        string.IsNullOrWhiteSpace(lang) ? lang : lang.Split('-')[0].ToLowerInvariant();

    /// <summary>Normalize text to a set of lowercase word tokens for near-duplicate comparison.</summary>
    private static HashSet<string> Tokenize(string text)
    {
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var raw in text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))
        {
            var t = new string(raw.Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
            if (t.Length > 0) set.Add(t);
        }
        return set;
    }

    /// <summary>Jaccard similarity (|A∩B| / |A∪B|) of two token sets.</summary>
    private static double Jaccard(HashSet<string> a, HashSet<string> b)
    {
        if (a.Count == 0 && b.Count == 0) return 1.0;
        if (a.Count == 0 || b.Count == 0) return 0.0;
        var inter = 0;
        foreach (var t in a) if (b.Contains(t)) inter++;
        return (double)inter / (a.Count + b.Count - inter);
    }

    /// <summary>Pick a neural voice for a target language. Falls back to a multilingual voice.</summary>
    private string VoiceFor(string lang) => ShortCode(lang) switch
    {
        "en" => "en-US-AvaMultilingualNeural",
        "es" => "es-ES-ElviraNeural",
        "hi" => "hi-IN-SwaraNeural",
        "fr" => "fr-FR-DeniseNeural",
        "de" => "de-DE-KatjaNeural",
        "ja" => "ja-JP-NanamiNeural",
        "zh" => "zh-CN-XiaoxiaoNeural",
        "ar" => "ar-EG-SalmaNeural",
        "pt" => "pt-BR-FranciscaNeural",
        "ru" => "ru-RU-SvetlanaNeural",
        _ => _speechOptions.VoiceName
    };

    private void OnParticipantsUpdated(IParticipantCollection sender, CollectionEventArgs<IParticipant> args)
    {
        _ = _hub.BroadcastRosterAsync();
        // P1-T6: pre-warm a recognizer for each participant's audio stream so their first utterance
        // isn't a cold start. We can only warm once an audio MSI is known from the media streams.
        if (_flags.StreamingTranslation)
        {
            try
            {
                foreach (var p in _call.Participants)
                {
                    var streams = p.Resource?.MediaStreams;
                    if (streams is null) continue;
                    foreach (var ms in streams)
                    {
                        if ($"{ms.MediaType}" == "Audio" && uint.TryParse(ms.SourceId, out var msi) && msi != 0)
                        {
                            _ = GetPipeline(msi);
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "Pipeline pre-warm failed");
            }
        }
    }

    /// <summary>Map a media-source id (MSI) to the owning participant's identity.</summary>
    private (string? Id, string Name) ResolveParticipantByMsi(uint msi)
    {
        try
        {
            var key = msi.ToString();
            foreach (var p in _call.Participants)
            {
                var streams = p.Resource?.MediaStreams;
                if (streams is null) continue;
                foreach (var ms in streams)
                {
                    if ($"{ms.MediaType}" == "Audio" && ms.SourceId == key)
                    {
                        return (ParticipantId(p), ParticipantName(p));
                    }
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Participant resolution failed for MSI {Msi}", msi);
        }
        return (null, "Speaker");
    }

    /// <summary>Snapshot of in-meeting participants for the speaker picker.</summary>
    private IReadOnlyList<RosterEntry> GetRoster()
    {
        var list = new List<RosterEntry>();
        try
        {
            foreach (var p in _call.Participants)
            {
                var id = ParticipantId(p);
                if (id is null) continue;
                list.Add(new RosterEntry(id, ParticipantName(p)));
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Roster build failed");
        }
        return list;
    }

    private static string? ParticipantId(IParticipant p) => p.Resource?.Info?.Identity?.User?.Id;

    private static string ParticipantName(IParticipant p) =>
        p.Resource?.Info?.Identity?.User?.DisplayName ?? "Speaker";

    public void Dispose()
    {
        _audioSocket.AudioMediaReceived -= OnAudioMediaReceived;
        _call.Participants.OnUpdated -= OnParticipantsUpdated;
        _hub.PrefsChanged -= OnPrefsChanged;
        _silenceTimer.Dispose();
        foreach (var t in _finalizeTimers.Values) t.Dispose();
        _finalizeTimers.Clear();
        _lastPartial.Clear();
        _lastFinalSrc.Clear();
        _lastFinalBySpeaker.Clear();
        _suppressSdkFinalUntil.Clear();
        _lastRealAudioAt.Clear();
        foreach (var pipe in _pipelines.Values)
        {
            pipe.Dispose();
        }
        _pipelines.Clear();
        _pipelineLang.Clear();
        _agentSpeech?.Dispose();
    }
}
