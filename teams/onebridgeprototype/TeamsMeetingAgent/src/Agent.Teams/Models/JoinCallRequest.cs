namespace TeamsMeetingAgent.Models;

/// <summary>Request body for POST /joinCall.</summary>
public sealed class JoinCallRequest
{
    /// <summary>The Teams meeting join URL (the "Click here to join the meeting" link).</summary>
    public string JoinUrl { get; set; } = string.Empty;
}
