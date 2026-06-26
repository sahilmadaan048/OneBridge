using Azure.Core;
using Azure.Identity;
using Microsoft.CognitiveServices.Speech;
using Microsoft.CognitiveServices.Speech.Audio;
using Microsoft.CognitiveServices.Speech.Translation;
using Microsoft.Extensions.Options;
using System.Collections.Concurrent;
using TeamsMeetingAgent.Configuration;

namespace TeamsMeetingAgent.Media;

/// <summary>
/// Wraps Azure Speech for one session. Supports two input modes:
///  - microphone (local test agent)
///  - push stream of 16 kHz/16-bit/mono PCM (Teams meeting audio)
/// and low-latency output: speak directly to the default speaker (local) or return raw PCM (Teams).
/// </summary>
public sealed class SpeechService : IDisposable
{
    // Teams audio sockets deliver 16-bit PCM mono @ 16 kHz; we match that everywhere.
    private static readonly AudioStreamFormat PcmFormat = AudioStreamFormat.GetWaveFormatPCM(16000, 16, 1);

    private readonly SpeechConfig _config;
    private readonly SpeechOptions _options;
    private SpeechConfig? _pcmConfig;    // separate config that emits raw 16 kHz PCM (Teams)

    private PushAudioInputStream? _pushStream;
    private SpeechRecognizer? _recognizer;
    private TranslationRecognizer? _translator;   // fused STT + machine translation (streaming)
    private SpeechSynthesizer? _dataSynth;     // returns PCM bytes (Teams)
    private SpeechSynthesizer? _speakerSynth;  // plays to default speaker (local)

    // Per-voice streaming PCM synthesizers (one per neural voice / target language).
    private readonly ConcurrentDictionary<string, SpeechSynthesizer> _voiceSynths = new();
    private volatile Action<byte[]>? _pcmChunkSink;
    // Serializes streaming synthesis so concurrent callers (e.g. fanning one final out to several
    // listeners of the same speaker) can't overwrite the shared chunk sink and cross-deliver audio.
    private readonly SemaphoreSlim _synthGate = new(1, 1);

    private volatile bool _isSpeaking;

    /// <summary>Final recognized utterance.</summary>
    public event Action<string>? Recognized;

    /// <summary>Partial (in-progress) recognition — used for fast barge-in detection.</summary>
    public event Action<string>? Recognizing;

    /// <summary>Partial fused translation: (sourceText, {targetLang -> translatedText}).</summary>
    public event Action<string, IReadOnlyDictionary<string, string>>? TranslationRecognizing;

    /// <summary>Final fused translation: (sourceText, {targetLang -> translatedText}).</summary>
    public event Action<string, IReadOnlyDictionary<string, string>>? TranslationRecognized;

    public bool IsSpeaking => _isSpeaking;

    public SpeechService(IOptions<SpeechOptions> options)
    {
        _options = options.Value;
        _config = CreateSpeechConfig();
    }

    /// <summary>Build a SpeechConfig using API key or Microsoft Entra (AAD) auth, plus language/voice.</summary>
    private SpeechConfig CreateSpeechConfig(bool setRecognitionLanguage = true)
    {
        SpeechConfig config;
        if (!string.IsNullOrWhiteSpace(_options.Key) && !_options.Key.Contains('<'))
        {
            // API-key auth (only if a key is explicitly provided).
            config = SpeechConfig.FromSubscription(_options.Key, _options.Region);
        }
        else
        {
            // Microsoft Entra (AAD) auth against the resource's custom-domain endpoint.
            // Passing the TokenCredential lets the Speech SDK refresh tokens automatically.
            config = SpeechConfig.FromEndpoint(new Uri(_options.Endpoint), new DefaultAzureCredential());
        }

        // For auto-detect (multi-language) recognition we must NOT pin a single recognition language.
        if (setRecognitionLanguage)
        {
            config.SpeechRecognitionLanguage = _options.Language;
        }
        config.SpeechSynthesisVoiceName = _options.VoiceName;
        // End-of-turn detection: how long a pause counts as "you finished speaking".
        config.SetProperty(PropertyId.Speech_SegmentationSilenceTimeoutMs, _options.SilenceTimeoutMs.ToString());
        return config;
    }

    // ---- Recognition -------------------------------------------------------------------------

    /// <summary>Start continuous recognition from the default microphone (local agent).</summary>
    public async Task StartFromMicrophoneAsync()
    {
        _recognizer = new SpeechRecognizer(_config, AudioConfig.FromDefaultMicrophoneInput());
        WireRecognizer();
        await _recognizer.StartContinuousRecognitionAsync();
    }

    /// <summary>Start continuous recognition fed by <see cref="PushAudio"/> (Teams meeting audio).
    /// When <paramref name="fixedLanguage"/> is supplied (e.g. "hi" or "hi-IN") the recognizer is
    /// pinned to that language for reliable transcription; otherwise continuous language
    /// identification is used across the configured candidate languages.</summary>
    public async Task StartFromPushStreamAsync(string? fixedLanguage = null)
    {
        _pushStream = AudioInputStream.CreatePushStream(PcmFormat);
        var audioConfig = AudioConfig.FromStreamInput(_pushStream);
        var recoConfig = CreateSpeechConfig(setRecognitionLanguage: false);

        if (!string.IsNullOrWhiteSpace(fixedLanguage) && !fixedLanguage.Equals("auto", StringComparison.OrdinalIgnoreCase))
        {
            recoConfig.SpeechRecognitionLanguage = NormalizeLocale(fixedLanguage);
            _recognizer = new SpeechRecognizer(recoConfig, audioConfig);
        }
        else
        {
            var langs = (_options.CandidateLanguages is { Length: > 0 })
                ? _options.CandidateLanguages
                : new[] { "en-US", "hi-IN", "es-ES", "fr-FR", "de-DE" };
            recoConfig.SetProperty(PropertyId.SpeechServiceConnection_LanguageIdMode, "Continuous");
            var autoDetect = AutoDetectSourceLanguageConfig.FromLanguages(langs);
            _recognizer = new SpeechRecognizer(recoConfig, autoDetect, audioConfig);
        }

        WireRecognizer();
        await _recognizer.StartContinuousRecognitionAsync();
    }

    /// <summary>Map a short language code (e.g. "hi") or locale to a Speech recognition locale.</summary>
    private static string NormalizeLocale(string lang)
    {
        if (lang.Contains('-')) return lang; // already a locale like hi-IN
        return lang.ToLowerInvariant() switch
        {
            "en" => "en-US",
            "hi" => "hi-IN",
            "es" => "es-ES",
            "fr" => "fr-FR",
            "de" => "de-DE",
            "ja" => "ja-JP",
            "zh" or "zh-hans" => "zh-CN",
            "ar" => "ar-EG",
            "pt" => "pt-BR",
            "ru" => "ru-RU",
            _ => lang
        };
    }

    /// <summary>Feed inbound meeting audio (16 kHz/16-bit/mono PCM) to the recognizer.</summary>
    public void PushAudio(byte[] pcm)
    {
        // Tolerate a frame arriving while the recognizer is being recycled (e.g. a per-speaker
        // source-language change disposes this pipeline): the push stream may already be closed.
        try { _pushStream?.Write(pcm); }
        catch (ApplicationException) { /* stream closing/closed — drop this frame */ }
        catch (ObjectDisposedException) { /* disposed — drop this frame */ }
    }

    // ---- Streaming translation (fused STT + machine translation) ------------------------------

    /// <summary>Start a fused streaming translation session over <see cref="PushAudio"/>. One
    /// session both transcribes and translates, emitting partial translations as the person speaks
    /// (low latency) and a corrected final at end-of-turn. <paramref name="sourceLang"/> may be a
    /// language/locale (e.g. "hi" or "hi-IN") to pin recognition, or null/"auto" for continuous
    /// language identification across the configured candidate languages.</summary>
    public async Task StartTranslationFromPushStreamAsync(string? sourceLang, IEnumerable<string> targetLangs)
    {
        _pushStream = AudioInputStream.CreatePushStream(PcmFormat);
        var audioConfig = AudioConfig.FromStreamInput(_pushStream);
        var pinned = !string.IsNullOrWhiteSpace(sourceLang)
            && !sourceLang!.Equals("auto", StringComparison.OrdinalIgnoreCase);

        var cfg = CreateTranslationConfig(setRecognitionLanguage: pinned ? NormalizeLocale(sourceLang!) : null);
        foreach (var t in targetLangs.Select(ShortCode).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (!string.IsNullOrWhiteSpace(t)) cfg.AddTargetLanguage(t);
        }

        if (pinned)
        {
            _translator = new TranslationRecognizer(cfg, audioConfig);
        }
        else
        {
            var langs = (_options.CandidateLanguages is { Length: > 0 })
                ? _options.CandidateLanguages
                : new[] { "en-US", "hi-IN", "es-ES", "fr-FR", "de-DE" };
            cfg.SetProperty(PropertyId.SpeechServiceConnection_LanguageIdMode, "Continuous");
            var autoDetect = AutoDetectSourceLanguageConfig.FromLanguages(langs);
            _translator = new TranslationRecognizer(cfg, autoDetect, audioConfig);
        }

        _translator.Recognizing += (_, e) =>
        {
            if (e.Result.Reason == ResultReason.TranslatingSpeech && e.Result.Translations.Count > 0)
            {
                TranslationRecognizing?.Invoke(e.Result.Text, e.Result.Translations);
            }
        };
        _translator.Recognized += (_, e) =>
        {
            if (e.Result.Reason == ResultReason.TranslatedSpeech && e.Result.Translations.Count > 0)
            {
                TranslationRecognized?.Invoke(e.Result.Text, e.Result.Translations);
            }
        };
        _translator.Canceled += (_, e) =>
            Console.Error.WriteLine($"[Translation canceled] {e.Reason}: {e.ErrorDetails}");

        await _translator.StartContinuousRecognitionAsync();
    }

    /// <summary>Add a target language to the running translation session (avoids a teardown when a
    /// user picks a new language mid-meeting). No-op if not translating.</summary>
    public void AddTranslationTargetLanguage(string lang)
    {
        var code = ShortCode(lang);
        if (_translator is not null && !string.IsNullOrWhiteSpace(code))
        {
            try { _translator.AddTargetLanguage(code); } catch { /* already added / unsupported */ }
        }
    }

    /// <summary>Build a SpeechTranslationConfig mirroring the STT auth (API key or Microsoft Entra).
    /// When <paramref name="setRecognitionLanguage"/> is a locale, recognition is pinned to it.</summary>
    private SpeechTranslationConfig CreateTranslationConfig(string? setRecognitionLanguage)
    {
        SpeechTranslationConfig config;
        if (!string.IsNullOrWhiteSpace(_options.Key) && !_options.Key.Contains('<'))
        {
            config = SpeechTranslationConfig.FromSubscription(_options.Key, _options.Region);
        }
        else
        {
            // Microsoft Entra (AAD) auth: fetch a token and present it in the Speech aad# format.
            config = SpeechTranslationConfig.FromEndpoint(new Uri(_options.Endpoint));
            var token = new DefaultAzureCredential()
                .GetToken(new TokenRequestContext(new[] { "https://cognitiveservices.azure.com/.default" }));
            config.AuthorizationToken = $"aad#{_options.ResourceId}#{token.Token}";
        }

        if (!string.IsNullOrWhiteSpace(setRecognitionLanguage))
        {
            config.SpeechRecognitionLanguage = setRecognitionLanguage;
        }
        config.SetProperty(PropertyId.Speech_SegmentationSilenceTimeoutMs, _options.SilenceTimeoutMs.ToString());
        return config;
    }

    /// <summary>Reduce a language/locale to the short code Azure Translator expects (e.g. "hi-IN" -> "hi").</summary>
    private static string ShortCode(string lang) =>
        string.IsNullOrWhiteSpace(lang) ? lang : lang.Split('-')[0].ToLowerInvariant();

    private void WireRecognizer()
    {
        _recognizer!.Recognized += (_, e) =>
        {
            if (e.Result.Reason == ResultReason.RecognizedSpeech && !string.IsNullOrWhiteSpace(e.Result.Text))
            {
                Recognized?.Invoke(e.Result.Text);
            }
        };
        _recognizer.Recognizing += (_, e) =>
        {
            if (!string.IsNullOrWhiteSpace(e.Result.Text))
            {
                Recognizing?.Invoke(e.Result.Text);
            }
        };
        _recognizer.Canceled += (_, e) =>
        {
            // Surface (don't crash on) recognition errors, e.g. the mic device was removed.
            Console.Error.WriteLine($"[STT canceled] {e.Reason}: {e.ErrorDetails}");
        };
    }

    // ---- Synthesis ---------------------------------------------------------------------------

    /// <summary>Speak text to the default speaker (local agent). Low-latency, streams as it synthesizes.</summary>
    public async Task SpeakToSpeakerAsync(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return;
        // Use the default-speaker config (NOT the raw-PCM one) so playback is clean audio.
        _speakerSynth ??= new SpeechSynthesizer(_config, AudioConfig.FromDefaultSpeakerOutput());
        _isSpeaking = true;
        try
        {
            using var result = await _speakerSynth.SpeakTextAsync(text);
            if (result.Reason == ResultReason.Canceled)
            {
                var details = SpeechSynthesisCancellationDetails.FromResult(result);
                Console.Error.WriteLine($"[TTS canceled] {details.Reason}: {details.ErrorDetails}");
            }
        }
        finally
        {
            _isSpeaking = false;
        }
    }

    /// <summary>Synthesize raw 16 kHz PCM for playback into a Teams meeting.</summary>
    public async Task<byte[]> SynthesizePcmAsync(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return Array.Empty<byte>();
        if (_pcmConfig is null)
        {
            _pcmConfig = CreateSpeechConfig();
            _pcmConfig.SetSpeechSynthesisOutputFormat(SpeechSynthesisOutputFormat.Raw16Khz16BitMonoPcm);
        }
        _dataSynth ??= new SpeechSynthesizer(_pcmConfig, audioConfig: null);
        using var result = await _dataSynth.SpeakTextAsync(text);
        if (result.Reason == ResultReason.Canceled)
        {
            var details = SpeechSynthesisCancellationDetails.FromResult(result);
            Console.Error.WriteLine($"[TTS canceled] {details.Reason}: {details.ErrorDetails}");
        }
        return result.Reason == ResultReason.SynthesizingAudioCompleted ? result.AudioData : Array.Empty<byte>();
    }

    /// <summary>Synthesize raw 16 kHz PCM with a per-language neural voice, streaming chunks to
    /// <paramref name="onChunk"/> as they are produced so the first audio plays with minimal delay.
    /// Synthesizers are cached per voice to avoid cold-start on reuse.</summary>
    public async Task SynthesizePcmStreamAsync(string text, string? voiceName, Action<byte[]> onChunk)
    {
        if (string.IsNullOrWhiteSpace(text)) return;
        var voice = string.IsNullOrWhiteSpace(voiceName) ? _options.VoiceName : voiceName!;
        var synth = GetVoiceSynth(voice);
        // One synthesis at a time per service: the chunk sink is a shared field, so overlapping
        // calls would otherwise deliver one listener's audio to another.
        await _synthGate.WaitAsync();
        _pcmChunkSink = onChunk;
        _isSpeaking = true;
        try
        {
            using var result = await synth.SpeakTextAsync(text);
            if (result.Reason == ResultReason.Canceled)
            {
                var details = SpeechSynthesisCancellationDetails.FromResult(result);
                Console.Error.WriteLine($"[TTS canceled] {details.Reason}: {details.ErrorDetails}");
            }
        }
        finally
        {
            _pcmChunkSink = null;
            _isSpeaking = false;
            _synthGate.Release();
        }
    }

    /// <summary>Get (or lazily build) a streaming PCM synthesizer for a specific neural voice.</summary>
    private SpeechSynthesizer GetVoiceSynth(string voice) => _voiceSynths.GetOrAdd(voice, v =>
    {
        var cfg = CreateSpeechConfig();
        cfg.SpeechSynthesisVoiceName = v;
        cfg.SetSpeechSynthesisOutputFormat(SpeechSynthesisOutputFormat.Raw16Khz16BitMonoPcm);
        var s = new SpeechSynthesizer(cfg, audioConfig: null);
        s.Synthesizing += (_, e) =>
        {
            var sink = _pcmChunkSink; // sequential synthesis per service, so a single live sink is safe
            if (sink is not null && e.Result.AudioData.Length > 0) sink(e.Result.AudioData);
        };
        return s;
    });

    /// <summary>Interrupt current speech (barge-in).</summary>
    public async Task StopSpeakingAsync()
    {
        if (_speakerSynth is not null) await _speakerSynth.StopSpeakingAsync();
        if (_dataSynth is not null) await _dataSynth.StopSpeakingAsync();
        _isSpeaking = false;
    }

    public void Dispose()
    {
        try { _recognizer?.StopContinuousRecognitionAsync().GetAwaiter().GetResult(); } catch { /* best effort */ }
        try { _translator?.StopContinuousRecognitionAsync().GetAwaiter().GetResult(); } catch { /* best effort */ }
        _recognizer?.Dispose();
        _translator?.Dispose();
        _dataSynth?.Dispose();
        _speakerSynth?.Dispose();
        foreach (var s in _voiceSynths.Values) s.Dispose();
        _voiceSynths.Clear();
        _pushStream?.Dispose();
        _synthGate.Dispose();
    }
}
