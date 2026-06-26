using Microsoft.Graph.Communications.Calls;

namespace TeamsMeetingAgent.Bot;

/// <summary>Top-level bot: builds the calling client and joins meetings on demand.</summary>
public interface IBotService
{
    /// <summary>Join a Teams meeting from its join URL and start listening.</summary>
    Task<ICall> JoinMeetingAsync(string joinUrl, CancellationToken cancellationToken = default);

    /// <summary>Leave a previously joined meeting (no-op if not currently joined).</summary>
    Task LeaveMeetingAsync(string joinUrl, CancellationToken cancellationToken = default);

    /// <summary>Leave every meeting the bot is currently joined to (used when the last hub
    /// connection closes, so one user stopping doesn't drop the bot for everyone).</summary>
    Task LeaveActiveAsync(CancellationToken cancellationToken = default);

    /// <summary>Ask the agent and speak its answer aloud into the active meeting(s) (panel button).</summary>
    Task SpeakToActiveMeetingAsync(string text);

    /// <summary>Number of meetings the bot is currently joined to (for health checks / autoscale).</summary>
    int ActiveCalls { get; }

    /// <summary>The underlying Graph Communications client (used by the notifications webhook).</summary>
    Microsoft.Graph.Communications.Client.ICommunicationsClient Client { get; }
}
