using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Options;
using TeamsMeetingAgent.Configuration;

namespace TeamsMeetingAgent.Media;

/// <summary>
/// Translates text into a target language via the Azure Translator Text API. The Translator
/// resource is first-party (in the customer's own subscription); no transcripts are persisted.
/// TTS is performed privately in the user's browser, so this service returns text only.
/// </summary>
public sealed class TranslationService
{
    private readonly HttpClient _http;
    private readonly TranslatorOptions _options;
    private readonly ILogger<TranslationService> _logger;

    public TranslationService(HttpClient http, IOptions<TranslatorOptions> options, ILogger<TranslationService> logger)
    {
        _http = http;
        _options = options.Value;
        _logger = logger;
    }

    public bool IsConfigured => !string.IsNullOrWhiteSpace(_options.Key) && !_options.Key.Contains('<');

    /// <summary>Translate <paramref name="text"/> into <paramref name="targetLang"/>. Returns the
    /// original text unchanged if Translator is not configured.</summary>
    public async Task<(string Translated, string From)> TranslateAsync(
        string text, string targetLang, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(text) || !IsConfigured)
        {
            return (text, "unknown");
        }

        var url = $"{_options.Endpoint.TrimEnd('/')}/translate?api-version=3.0&to={Uri.EscapeDataString(targetLang)}";
        using var request = new HttpRequestMessage(HttpMethod.Post, url);
        request.Headers.Add("Ocp-Apim-Subscription-Key", _options.Key);
        if (!string.IsNullOrWhiteSpace(_options.Region))
        {
            request.Headers.Add("Ocp-Apim-Subscription-Region", _options.Region);
        }
        request.Content = JsonContent.Create(new[] { new { Text = text } });

        using var response = await _http.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Translator returned {Status}", (int)response.StatusCode);
            return (text, "unknown");
        }

        using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
        var first = doc.RootElement[0];
        var translated = first.GetProperty("translations")[0].GetProperty("text").GetString() ?? text;
        var from = first.TryGetProperty("detectedLanguage", out var det)
            ? det.GetProperty("language").GetString() ?? "unknown"
            : "unknown";
        return (translated, from);
    }
}
