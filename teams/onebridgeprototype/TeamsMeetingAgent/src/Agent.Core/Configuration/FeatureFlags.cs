namespace TeamsMeetingAgent.Configuration;

/// <summary>
/// Runtime feature switches so each phase of the production roadmap can ship inert and be
/// enabled per environment. Bound from the "Features" section of appsettings.json.
/// </summary>
public sealed class FeatureFlags
{
    public const string SectionName = "Features";

    /// <summary>P1: fuse STT + translation into one streaming session (partial translations).</summary>
    public bool StreamingTranslation { get; set; }

    /// <summary>P1: synthesize translated audio on the bot (neural) instead of the browser.</summary>
    public bool BotNeuralAudio { get; set; }

    /// <summary>P2: stream the live transcript to panels and feed it into the agent context.</summary>
    public bool LiveTranscriptToAgents { get; set; }

    /// <summary>P4: require an authenticated token before a hub connection is served.</summary>
    public bool HubAuth { get; set; }
}

/// <summary>Realtime hub options (auth). Bound from the "Hub" section of appsettings.json.</summary>
public sealed class HubOptions
{
    public const string SectionName = "Hub";

    /// <summary>Symmetric key used to validate short-lived hub access tokens (HMAC).</summary>
    public string TokenSigningKey { get; set; } = string.Empty;

    /// <summary>When true, reject hub connections that do not present a valid token.</summary>
    public bool RequireAuth { get; set; }
}
