using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using TeamsMeetingAgent.Bot;

namespace TeamsMeetingAgent.Realtime;

/// <summary>One participant entry sent to the Translator page for the speaker picker.</summary>
public sealed record RosterEntry(string Id, string Name);

/// <summary>
/// Lightweight WebSocket hub that connects Translator pages to the meeting bot. Because a media
/// call is pinned to one VM, this host serves the participants of the single active call. Each
/// connection carries its own translation preferences; <see cref="CallHandler"/> pushes
/// per-connection <c>translated</c> messages and broadcasts the <c>roster</c>.
/// </summary>
public sealed class RealtimeHub
{
    private readonly TranslatorSessionRegistry _registry;
    private readonly ILogger<RealtimeHub> _logger;
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, WebSocket> _sockets = new();

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>Supplies the current roster on demand (set by the active call handler).</summary>
    public Func<IReadOnlyList<RosterEntry>>? RosterProvider { get; set; }

    /// <summary>Raised when the last connection closes, so the bot can leave the meeting.</summary>
    public event Func<Task>? AllDisconnected;

    /// <summary>Raised when a connection opens, so a pending "leave when idle" can be cancelled.</summary>
    public event Action? Connected;

    /// <summary>Raised when any connection updates its preferences (e.g. source language).</summary>
    public event Action? PrefsChanged;

    public RealtimeHub(TranslatorSessionRegistry registry, ILogger<RealtimeHub> logger)
    {
        _registry = registry;
        _logger = logger;
    }

    public async Task HandleAsync(WebSocket socket, string? verifiedUserId = null)
    {
        var connectionId = Guid.NewGuid().ToString("n");
        _sockets[connectionId] = socket;
        var session = _registry.GetOrAdd(connectionId);
        if (!string.IsNullOrWhiteSpace(verifiedUserId))
        {
            // Pin the server-verified identity so a client cannot assert a different user.
            session.UserId = verifiedUserId;
            session.UserIdPinned = true;
        }
        _logger.LogInformation("Hub connection {Conn} opened ({Count} total)", connectionId, _sockets.Count);
        try { Connected?.Invoke(); } catch { /* best effort */ }

        var buffer = new byte[8192];
        try
        {
            while (socket.State == WebSocketState.Open)
            {
                using var ms = new MemoryStream();
                WebSocketReceiveResult result;
                do
                {
                    result = await socket.ReceiveAsync(buffer, CancellationToken.None);
                    if (result.MessageType == WebSocketMessageType.Close)
                    {
                        await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None);
                        return;
                    }
                    ms.Write(buffer, 0, result.Count);
                } while (!result.EndOfMessage);

                HandleMessage(connectionId, Encoding.UTF8.GetString(ms.ToArray()));
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Hub connection {Conn} faulted", connectionId);
        }
        finally
        {
            _sockets.TryRemove(connectionId, out _);
            _registry.Remove(connectionId);
            _logger.LogInformation("Hub connection {Conn} closed ({Count} remain)", connectionId, _sockets.Count);
            if (_sockets.IsEmpty && AllDisconnected is not null)
            {
                try { await AllDisconnected.Invoke(); } catch { /* best effort */ }
            }
        }
    }

    private void HandleMessage(string connectionId, string raw)
    {
        HubInbound? msg;
        try { msg = JsonSerializer.Deserialize<HubInbound>(raw, Json); }
        catch { return; }
        if (msg is null) return;

        var session = _registry.GetOrAdd(connectionId);
        switch (msg.Type)
        {
            case "subscribe":
            case "updatePrefs":
                session.SessionId = msg.SessionId ?? session.SessionId;
                if (!session.UserIdPinned) session.UserId = msg.UserId ?? session.UserId;
                session.SourceLang = msg.SourceLang ?? session.SourceLang;
                session.TargetLang = string.IsNullOrWhiteSpace(msg.TargetLang) ? session.TargetLang : msg.TargetLang!;
                session.Mode = string.IsNullOrWhiteSpace(msg.Mode) ? session.Mode : msg.Mode!;
                session.Incognito = msg.Incognito ?? session.Incognito;
                session.SpeakerIds = new HashSet<string>(msg.SpeakerIds ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
                PrefsChanged?.Invoke();
                if (msg.Type == "subscribe")
                {
                    _ = SendRosterAsync(connectionId);
                }
                break;
            case "unsubscribe":
                _registry.Remove(connectionId);
                break;
        }
    }

    public async Task SendRosterAsync(string connectionId)
    {
        var roster = RosterProvider?.Invoke() ?? Array.Empty<RosterEntry>();
        await SendToAsync(connectionId, new { type = "roster", participants = roster });
    }

    public async Task BroadcastRosterAsync()
    {
        var roster = RosterProvider?.Invoke() ?? Array.Empty<RosterEntry>();
        await BroadcastAsync(new { type = "roster", participants = roster });
    }

    public async Task SendToAsync(string connectionId, object payload)
    {
        if (!_sockets.TryGetValue(connectionId, out var socket) || socket.State != WebSocketState.Open) return;
        var bytes = JsonSerializer.SerializeToUtf8Bytes(payload, Json);
        try
        {
            await socket.SendAsync(bytes, WebSocketMessageType.Text, true, CancellationToken.None);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Send to {Conn} failed", connectionId);
        }
    }

    public async Task BroadcastAsync(object payload)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(payload, Json);
        foreach (var (conn, socket) in _sockets)
        {
            if (socket.State != WebSocketState.Open) continue;
            try { await socket.SendAsync(bytes, WebSocketMessageType.Text, true, CancellationToken.None); }
            catch (Exception ex) { _logger.LogDebug(ex, "Broadcast to {Conn} failed", conn); }
        }
    }

    private sealed class HubInbound
    {
        public string? Type { get; set; }
        public string? SessionId { get; set; }
        public string? UserId { get; set; }
        public string? SourceLang { get; set; }
        public string? TargetLang { get; set; }
        public string[]? SpeakerIds { get; set; }
        public string? Mode { get; set; }
        public bool? Incognito { get; set; }
    }
}
