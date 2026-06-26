using System.Diagnostics.Metrics;

namespace TeamsMeetingAgent.Diagnostics;

/// <summary>
/// Content-free latency telemetry for the translation pipeline. Records only durations and counts —
/// never transcripts or translations — so it is safe to emit even in incognito. Exported via the
/// "Onebridge" meter (wire up OpenTelemetry / Azure Monitor at the host).
/// </summary>
public sealed class LatencyMetrics : IDisposable
{
    public const string MeterName = "Onebridge";

    private readonly Meter _meter;
    private readonly Histogram<double> _partialToFinalMs;
    private readonly Histogram<double> _finalToFirstAudioMs;
    private readonly Counter<long> _translated;
    private readonly Counter<long> _audioTurns;

    public LatencyMetrics()
    {
        _meter = new Meter(MeterName);
        _partialToFinalMs = _meter.CreateHistogram<double>("onebridge.translate.partial_to_final.ms");
        _finalToFirstAudioMs = _meter.CreateHistogram<double>("onebridge.tts.final_to_first_audio.ms");
        _translated = _meter.CreateCounter<long>("onebridge.translated.count");
        _audioTurns = _meter.CreateCounter<long>("onebridge.audio.turns");
    }

    /// <summary>Time from the first partial of a turn to its final (perceived translation lag).</summary>
    public void RecordPartialToFinal(double ms) => _partialToFinalMs.Record(ms);

    /// <summary>Time from a final translation to the first synthesized audio chunk reaching the user.</summary>
    public void RecordFinalToFirstAudio(double ms) => _finalToFirstAudioMs.Record(ms);

    /// <summary>Count a delivered final translation.</summary>
    public void CountTranslated() => _translated.Add(1);

    /// <summary>Count a turn for which neural audio was streamed.</summary>
    public void CountAudioTurn() => _audioTurns.Add(1);

    public void Dispose() => _meter.Dispose();
}
