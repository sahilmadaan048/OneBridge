namespace TeamsMeetingAgent.Configuration;

/// <summary>Strongly-typed configuration bound from the "Bot" section of appsettings.json.</summary>
public sealed class BotOptions
{
    public const string SectionName = "Bot";

    /// <summary>Entra (AAD) application (client) id of the bot.</summary>
    public string AppId { get; set; } = string.Empty;

    /// <summary>Client secret. Prefer a certificate / Key Vault in production.</summary>
    public string AppSecret { get; set; } = string.Empty;

    /// <summary>Tenant id the bot operates in.</summary>
    public string TenantId { get; set; } = string.Empty;

    /// <summary>Public DNS name of this host, e.g. "bot.contoso.com".</summary>
    public string ServiceDnsName { get; set; } = string.Empty;

    /// <summary>Thumbprint of the TLS cert installed in LocalMachine\My.</summary>
    public string CertificateThumbprint { get; set; } = string.Empty;

    /// <summary>Public TCP port the media platform listens on (e.g. 8445).</summary>
    public int InstancePublicPort { get; set; } = 8445;

    /// <summary>Public HTTPS port for Graph call signaling (e.g. 443).</summary>
    public int CallSignalingPort { get; set; } = 443;

    /// <summary>Graph endpoint used to place/join calls.</summary>
    public string PlaceCallEndpointUrl { get; set; } = "https://graph.microsoft.com/v1.0";

    /// <summary>Public URL Graph posts call notifications to.</summary>
    public Uri CallControlBaseUrl => new($"https://{ServiceDnsName}:{CallSignalingPort}/api/calls");

    /// <summary>Public URL the media platform advertises.</summary>
    public Uri MediaServiceBaseUrl => new($"https://{ServiceDnsName}:{InstancePublicPort}");
}

public sealed class SpeechOptions
{
    public const string SectionName = "Speech";
    public string Region { get; set; } = string.Empty;
    /// <summary>API key (optional). Leave blank/placeholder to use Microsoft Entra (AAD) auth.</summary>
    public string Key { get; set; } = string.Empty;
    /// <summary>Custom-domain endpoint of the Speech resource. Required for AAD auth.
    /// e.g. https://your-custom-subdomain.cognitiveservices.azure.com/</summary>
    public string Endpoint { get; set; } = string.Empty;
    /// <summary>Full ARM resource id of the Speech resource (optional; informational).</summary>
    public string ResourceId { get; set; } = string.Empty;
    public string VoiceName { get; set; } = "en-US-AvaMultilingualNeural";
    public string Language { get; set; } = "en-US";
    /// <summary>Candidate source languages for continuous auto-detection of meeting speech
    /// (max 10). Foreign speech is transcribed in its own language, then translated.</summary>
    public string[] CandidateLanguages { get; set; } = new[]
    {
        "en-US", "hi-IN", "es-ES", "fr-FR", "de-DE",
        "ja-JP", "zh-CN", "ar-EG", "pt-BR", "ru-RU"
    };
    public string WakeWord { get; set; } = "hey agent";
    /// <summary>Milliseconds of silence that marks the end of your turn (when the agent will reply).</summary>
    public int SilenceTimeoutMs { get; set; } = 1500;
    /// <summary>If false, the agent replies to every utterance (no wake word needed).</summary>
    public bool RequireWakeWord { get; set; } = true;
    /// <summary>Interrupt the agent when the user speaks. Off by default because open speakers
    /// cause the mic to hear the agent (echo) and cancel its own speech. Enable only with headphones.</summary>
    public bool BargeInEnabled { get; set; } = false;

    /// <summary>Translation engine for meeting audio: "recognizer" fuses STT + machine translation
    /// into one streaming session (low latency, partial results); "rest" uses STT then a separate
    /// Translator REST call (legacy). Only takes effect when the StreamingTranslation feature is on.</summary>
    public string TranslationMode { get; set; } = "recognizer";

    /// <summary>Throttle (ms) for emitting partial translations so the feed isn't flooded.</summary>
    public int PartialDebounceMs { get; set; } = 250;

    /// <summary>How translated turns are delivered: "text" (browser TTS), "audio" (bot-synthesized
    /// neural PCM), or "both".</summary>
    public string SpeakDelivery { get; set; } = "text";
}

public sealed class AzureOpenAIOptions
{
    public const string SectionName = "AzureOpenAI";
    public string Endpoint { get; set; } = string.Empty;
    public string Key { get; set; } = string.Empty;
    public string Deployment { get; set; } = "gpt-4o";
}

public sealed class AzureAISearchOptions
{
    public const string SectionName = "AzureAISearch";
    public string Endpoint { get; set; } = string.Empty;
    public string Key { get; set; } = string.Empty;
    public string IndexName { get; set; } = "knowledge";
}

public sealed class WebSearchOptions
{
    public const string SectionName = "WebSearch";
    public string Endpoint { get; set; } = "https://api.bing.microsoft.com/v7.0/search";
    public string Key { get; set; } = string.Empty;
}

public sealed class TranslatorOptions
{
    public const string SectionName = "Translator";
    /// <summary>Azure Translator key. Leave blank to disable live translation (the bot then echoes text).</summary>
    public string Key { get; set; } = string.Empty;
    /// <summary>Translator resource region, e.g. "eastus2".</summary>
    public string Region { get; set; } = string.Empty;
    public string Endpoint { get; set; } = "https://api.cognitive.microsofttranslator.com";
}
