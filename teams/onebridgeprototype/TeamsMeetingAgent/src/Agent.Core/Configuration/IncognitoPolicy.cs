namespace TeamsMeetingAgent.Configuration;

/// <summary>
/// Single choke point for incognito enforcement. Every plane (bot translation pipeline, logging,
/// persistence) consults this instead of checking a raw boolean, so the rules live in one place.
///
/// Policy: first-party Azure services (Speech, Translator) run inside the customer's own tenant and
/// remain available in incognito — what incognito forbids is <b>persistence</b> and <b>content in
/// logs/telemetry</b>, plus external tools (web/search/graph) handled by the agents layer.
/// </summary>
public sealed class IncognitoPolicy
{
    /// <summary>First-party, in-tenant calls (Speech/Translator) stay allowed; persistence does not.</summary>
    public bool AllowFirstPartyAi(bool incognito) => true;

    /// <summary>External tools (web/search/graph) are disabled in incognito.</summary>
    public bool AllowExternalTools(bool incognito) => !incognito;

    /// <summary>Any write to durable storage is blocked in incognito.</summary>
    public bool AllowPersistence(bool incognito) => !incognito;

    /// <summary>Content (transcripts, translations) must never reach logs/telemetry in incognito.</summary>
    public bool AllowContentLogging(bool incognito) => !incognito;

    /// <summary>Redact content for any sink when incognito is on (returns null to drop the field).</summary>
    public string? RedactContent(bool incognito, string? content) => incognito ? null : content;
}
