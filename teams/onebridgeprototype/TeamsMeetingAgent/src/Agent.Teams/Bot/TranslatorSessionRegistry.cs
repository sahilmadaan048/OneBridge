using System.Collections.Concurrent;

namespace TeamsMeetingAgent.Bot;

/// <summary>Per-connection translator preferences for one Translator-page user.</summary>
public sealed class TranslatorSession
{
    public required string ConnectionId { get; init; }
    public string? SessionId { get; set; }
    public string? UserId { get; set; }
    /// <summary>True when UserId was set from a server-verified hub token (clients can't override it).</summary>
    public bool UserIdPinned { get; set; }
    public string SourceLang { get; set; } = "";
    public string TargetLang { get; set; } = "en";
    public HashSet<string> SpeakerIds { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public string Mode { get; set; } = "private";
    public bool Incognito { get; set; }
}

/// <summary>
/// Tracks active Translator sessions (one per connected Translator page). Used to fan out
/// per-user translations and to ref-count whether the bot should stay in the meeting.
/// </summary>
public sealed class TranslatorSessionRegistry
{
    private readonly ConcurrentDictionary<string, TranslatorSession> _byConnection = new();

    public TranslatorSession GetOrAdd(string connectionId) =>
        _byConnection.GetOrAdd(connectionId, id => new TranslatorSession { ConnectionId = id });

    public bool TryGet(string connectionId, out TranslatorSession session) =>
        _byConnection.TryGetValue(connectionId, out session!);

    public void Remove(string connectionId) => _byConnection.TryRemove(connectionId, out _);

    public IReadOnlyCollection<TranslatorSession> Sessions => _byConnection.Values.ToArray();

    public int Count => _byConnection.Count;
}
