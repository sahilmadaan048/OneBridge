using System.Collections.Concurrent;

namespace TeamsMeetingAgent.Diagnostics;

/// <summary>
/// In-memory ring buffer of recent agent activity (what it heard, asked, and answered) so it can
/// be observed live over HTTP at <c>/activity</c> without reading the file log on the host.
/// </summary>
public sealed class ActivityLog
{
    private const int MaxEntries = 200;
    private readonly ConcurrentQueue<string> _entries = new();

    /// <summary>Append a timestamped entry, trimming the buffer to the most recent entries.</summary>
    public void Add(string kind, string message)
    {
        var line = $"{DateTime.UtcNow:HH:mm:ss} [{kind}] {message}";
        _entries.Enqueue(line);
        while (_entries.Count > MaxEntries && _entries.TryDequeue(out _))
        {
        }
    }

    /// <summary>Return the most recent entries (oldest first).</summary>
    public IReadOnlyList<string> Recent(int count = 50)
    {
        var all = _entries.ToArray();
        var start = Math.Max(0, all.Length - count);
        return all[start..];
    }
}
