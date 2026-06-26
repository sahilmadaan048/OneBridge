using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using TeamsMeetingAgent.AI;
using TeamsMeetingAgent.Configuration;
using TeamsMeetingAgent.Media;

namespace TeamsMeetingAgent.Local;

/// <summary>
/// A fully local voice agent that runs on your machine using the default microphone and speaker.
/// It proves the entire brain (STT -> Azure OpenAI + tools -> TTS) end-to-end with no Teams/cloud
/// infrastructure. Say the wake word ("hey agent") followed by your question.
/// </summary>
public sealed class LocalVoiceAgent
{
    private const int RollingContextChars = 4000;

    private readonly SpeechService _speech;
    private readonly IAssistantService _assistant;
    private readonly SpeechOptions _options;
    private readonly ILogger<LocalVoiceAgent> _logger;

    private readonly Queue<string> _transcript = new();
    private int _transcriptLength;
    private volatile bool _busy;
    private CancellationTokenSource? _speakCts;
    private readonly Regex _wakeRegex;

    public LocalVoiceAgent(
        SpeechService speech,
        IAssistantService assistant,
        IOptions<SpeechOptions> options,
        ILogger<LocalVoiceAgent> logger)
    {
        _speech = speech;
        _assistant = assistant;
        _options = options.Value;
        _logger = logger;

        // Build a wake-word matcher that tolerates punctuation/extra spaces between words.
        var words = _options.WakeWord.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var pattern = string.Join("[^a-zA-Z0-9]+", words.Select(Regex.Escape));
        _wakeRegex = new Regex(pattern, RegexOptions.IgnoreCase | RegexOptions.Compiled);
    }

    public async Task RunAsync(CancellationToken cancellationToken)
    {
        _speech.Recognized += OnRecognized;
        _speech.Recognizing += OnRecognizing;
        await _speech.StartFromMicrophoneAsync();

        Console.WriteLine();
        Console.WriteLine("===========================================================");
        Console.WriteLine("  Local Voice Agent is listening on your microphone.");
        if (_options.RequireWakeWord)
        {
            Console.WriteLine($"  Say:  \"{_options.WakeWord}, <your question>\"");
        }
        else
        {
            Console.WriteLine($"  Just talk. Pause ~{_options.SilenceTimeoutMs / 1000.0:0.#}s and I'll reply.");
        }
        Console.WriteLine("  Press Ctrl+C to quit.");
        Console.WriteLine("===========================================================");
        Console.WriteLine();

        // Speak a greeting immediately so you can confirm voice output works.
        var greeting = _options.RequireWakeWord
            ? $"Hi! I am your voice agent. Say {_options.WakeWord}, followed by your question, and I will answer out loud."
            : "Hi! I am your voice agent. Just talk to me, and whenever you pause I will respond. How can I help?";
        await _speech.SpeakToSpeakerAsync(greeting);

        try
        {
            await Task.Delay(Timeout.Infinite, cancellationToken);
        }
        catch (OperationCanceledException)
        {
            // graceful shutdown
        }
    }

    /// <summary>Barge-in: if the user starts talking while the agent is speaking, stop talking.</summary>
    private void OnRecognizing(string partial)
    {
        // Disabled by default: with open speakers the mic hears the agent itself and would cancel it.
        if (_options.BargeInEnabled && _speech.IsSpeaking)
        {
            _speakCts?.Cancel();
            _ = _speech.StopSpeakingAsync();
        }
    }

    private void OnRecognized(string text)
    {
        Console.WriteLine($"[heard] {text}");

        if (_busy)
        {
            return;
        }

        string question;
        if (_options.RequireWakeWord)
        {
            // Match the wake word tolerant of punctuation/spacing, e.g. "Hey, Agent." or "hey   agent".
            var match = _wakeRegex.Match(text);
            if (!match.Success)
            {
                return;
            }
            Console.WriteLine($"[wake ] matched \"{match.Value}\"");
            question = text[(match.Index + match.Length)..].Trim(' ', ',', '.', '!', '?');
        }
        else
        {
            // Conversational mode: respond to any utterance with a few words.
            question = text.Trim();
            if (question.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length < 2)
            {
                return; // ignore one-word noise / echoes
            }
        }

        if (string.IsNullOrWhiteSpace(question))
        {
            return;
        }

        AppendTranscript($"User: {question}");
        _ = HandleQuestionAsync(question);
    }

    private async Task HandleQuestionAsync(string question)
    {
        _busy = true;
        _speakCts = new CancellationTokenSource();
        try
        {
            Console.WriteLine($"[you ] {question}");
            Console.Write("[agent] ");

            var answer = new System.Text.StringBuilder();
            // Stream sentence-by-sentence: speak each chunk as soon as it's ready (low latency).
            await foreach (var chunk in _assistant.AnswerStreamingAsync(question, GetContext(), _speakCts.Token))
            {
                if (_speakCts.Token.IsCancellationRequested) break;
                Console.Write(chunk + " ");
                answer.Append(chunk).Append(' ');
                await _speech.SpeakToSpeakerAsync(chunk);
            }
            Console.WriteLine();

            if (answer.Length > 0)
            {
                AppendTranscript($"Agent: {answer.ToString().Trim()}");
            }
        }
        catch (OperationCanceledException)
        {
            Console.WriteLine(" (interrupted)");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to answer");
        }
        finally
        {
            _busy = false;
        }
    }

    private string GetContext()
    {
        lock (_transcript)
        {
            return string.Join('\n', _transcript);
        }
    }

    private void AppendTranscript(string text)
    {
        lock (_transcript)
        {
            _transcript.Enqueue(text);
            _transcriptLength += text.Length;
            while (_transcriptLength > RollingContextChars && _transcript.Count > 0)
            {
                _transcriptLength -= _transcript.Dequeue().Length;
            }
        }
    }
}
