using System.Collections.Concurrent;
using System.Text.RegularExpressions;
using System.Web;
using Microsoft.Graph.Communications.Calls;
using Microsoft.Graph.Communications.Calls.Media;
using Microsoft.Graph.Communications.Client;
using Microsoft.Graph.Communications.Common.Telemetry;
using Microsoft.Graph.Communications.Resources;
using Microsoft.Graph.Contracts;
using Microsoft.Graph.Models;
using Microsoft.Extensions.Options;
using Microsoft.Skype.Bots.Media;
using TeamsMeetingAgent.AI;
using TeamsMeetingAgent.Configuration;
using TeamsMeetingAgent.Media;

namespace TeamsMeetingAgent.Bot;

/// <summary>
/// Builds the Graph Communications calling client (signaling + application-hosted media) and
/// joins Teams meetings. Each joined call gets a <see cref="CallHandler"/> that owns the audio
/// pipeline (STT -> assistant -> TTS).
/// </summary>
public sealed partial class BotService : IBotService, IDisposable
{
    private readonly BotOptions _options;
    private readonly IServiceProvider _services;
    private readonly IGraphLogger _graphLogger;
    private readonly ConcurrentDictionary<string, CallHandler> _callHandlers = new();
    private readonly ConcurrentDictionary<string, ICall> _callsByJoinKey = new();

    public ICommunicationsClient Client { get; }

    /// <summary>Number of meetings currently joined (for health checks / autoscale routing).</summary>
    public int ActiveCalls => _callsByJoinKey.Count;

    public BotService(IOptions<BotOptions> options, IServiceProvider services)
    {
        _options = options.Value;
        _services = services;
        _graphLogger = new GraphLogger(nameof(BotService));

        var mediaSettings = new MediaPlatformSettings
        {
            ApplicationId = _options.AppId,
            MediaPlatformInstanceSettings = new MediaPlatformInstanceSettings
            {
                CertificateThumbprint = _options.CertificateThumbprint,
                InstanceInternalPort = _options.InstancePublicPort,
                InstancePublicPort = _options.InstancePublicPort,
                InstancePublicIPAddress = System.Net.IPAddress.Any,
                ServiceFqdn = _options.ServiceDnsName,
            },
        };

        Client = new CommunicationsClientBuilder(nameof(TeamsMeetingAgent), _options.AppId, _graphLogger)
            .SetAuthenticationProvider(new AuthenticationProvider(_options.AppId, _options.AppSecret, _graphLogger))
            .SetNotificationUrl(_options.CallControlBaseUrl)
            .SetMediaPlatformSettings(mediaSettings)
            .SetServiceBaseUrl(new Uri(_options.PlaceCallEndpointUrl))
            .Build();

        Client.Calls().OnIncoming += OnCallsUpdated;
        Client.Calls().OnUpdated += OnCallsUpdated;
    }

    public async Task<ICall> JoinMeetingAsync(string joinUrl, CancellationToken cancellationToken = default)
    {
        // Idempotent: if we are already in this meeting, reuse the existing call.
        var joinKey = NormalizeJoinKey(joinUrl);
        if (_callsByJoinKey.TryGetValue(joinKey, out var existing))
        {
            return existing;
        }

        var mediaSession = Client.CreateMediaSession(
            new AudioSocketSettings
            {
                // Send + receive: the bot listens/translates (receive) AND can speak agent answers
                // back into the meeting for everyone to hear (send).
                StreamDirections = StreamDirection.Sendrecv,
                // 16 kHz PCM matches what we feed to Azure Speech.
                SupportedAudioFormat = AudioFormat.Pcm16K,
                // Per-participant (unmixed) audio so each speaker is transcribed on their own stream.
                ReceiveUnmixedMeetingAudio = true,
            },
            mediaSessionId: Guid.NewGuid());

        JoinMeetingParameters joinParams;

        var modern = TryParseMeetingId(joinUrl);
        if (modern is not null)
        {
            // Modern link: https://teams.microsoft.com/meet/<joinMeetingId>?p=<passcode>
            var meetingInfo = new JoinMeetingIdMeetingInfo
            {
                JoinMeetingId = modern.Value.JoinMeetingId,
                Passcode = string.IsNullOrEmpty(modern.Value.Passcode) ? null : modern.Value.Passcode,
            };
            joinParams = new JoinMeetingParameters(chatInfo: null!, meetingInfo, mediaSession)
            {
                TenantId = _options.TenantId,
            };
        }
        else
        {
            // Classic link: https://teams.microsoft.com/l/meetup-join/<thread>/<msg>?context={Tid,Oid}
            var (chatThreadId, organizerId, tenantId, messageId) = ParseJoinUrl(joinUrl);
            var chatInfo = new ChatInfo
            {
                ThreadId = chatThreadId,
                MessageId = messageId,
            };
            var meetingInfo = new OrganizerMeetingInfo
            {
                Organizer = new IdentitySet
                {
                    User = new Identity { Id = organizerId },
                },
            };
            meetingInfo.Organizer.User.SetTenantId(tenantId ?? _options.TenantId);
            joinParams = new JoinMeetingParameters(chatInfo, meetingInfo, mediaSession)
            {
                TenantId = tenantId ?? _options.TenantId,
            };
        }

        var call = await Client.Calls().AddAsync(joinParams, cancellationToken: cancellationToken);
        _callsByJoinKey[joinKey] = call;
        return call;
    }

    /// <summary>Leave a meeting we previously joined. Safe to call when not joined.</summary>
    public async Task LeaveMeetingAsync(string joinUrl, CancellationToken cancellationToken = default)
    {
        var joinKey = NormalizeJoinKey(joinUrl);
        if (_callsByJoinKey.TryRemove(joinKey, out var call))
        {
            try
            {
                await call.DeleteAsync().ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                _graphLogger.Error(ex, "Failed to leave meeting");
            }
        }
    }

    private static string NormalizeJoinKey(string joinUrl) => joinUrl.Trim().ToLowerInvariant();

    /// <summary>Ask the agent and speak the answer into the meeting(s) the bot is currently in.
    /// Used by the panel "ask the meeting" button. Typically there is one active call.</summary>
    public async Task SpeakToActiveMeetingAsync(string text)
    {
        foreach (var handler in _callHandlers.Values)
        {
            await handler.SpeakAgentAnswerAsync(text);
        }
    }

    /// <summary>Leave every meeting the bot is currently joined to (used when the last hub
    /// connection closes, so one user stopping doesn't drop the bot for everyone).</summary>
    public async Task LeaveActiveAsync(CancellationToken cancellationToken = default)
    {
        foreach (var key in _callsByJoinKey.Keys.ToArray())
        {
            if (_callsByJoinKey.TryRemove(key, out var call))
            {
                try { await call.DeleteAsync().ConfigureAwait(false); }
                catch (Exception ex) { _graphLogger.Error(ex, "Failed to leave meeting (idle)"); }
            }
        }
    }

    /// <summary>Parse a modern Teams meeting link of the form
    /// https://teams.microsoft.com/meet/&lt;joinMeetingId&gt;?p=&lt;passcode&gt;. Returns null for classic links.</summary>
    private static (string JoinMeetingId, string? Passcode)? TryParseMeetingId(string joinUrl)
    {
        var idMatch = Regex.Match(joinUrl, @"teams\.microsoft\.com/meet/(?<id>\d+)", RegexOptions.IgnoreCase);
        if (!idMatch.Success)
        {
            return null;
        }
        string? passcode = null;
        var pMatch = Regex.Match(joinUrl, @"[?&]p=(?<p>[^&]+)");
        if (pMatch.Success)
        {
            passcode = Uri.UnescapeDataString(pMatch.Groups["p"].Value);
        }
        return (idMatch.Groups["id"].Value, passcode);
    }

    private void OnCallsUpdated(ICallCollection sender, CollectionEventArgs<ICall> args)
    {
        foreach (var call in args.AddedResources)
        {
            // Exactly one handler per call. OnCallsUpdated is wired to BOTH OnIncoming and OnUpdated,
            // so the same call can surface in AddedResources more than once. Creating a second handler
            // would subscribe a second AudioMediaReceived listener and process every utterance twice
            // (each line/translation/agent answer duplicated). Guard against that.
            if (_callHandlers.ContainsKey(call.Id)) continue;
            var handler = new CallHandler(call, _services);
            if (!_callHandlers.TryAdd(call.Id, handler))
            {
                handler.Dispose(); // lost a race to another thread; discard this one
            }
        }

        foreach (var call in args.RemovedResources)
        {
            if (_callHandlers.TryRemove(call.Id, out var handler))
            {
                handler.Dispose();
            }
            foreach (var kv in _callsByJoinKey)
            {
                if (ReferenceEquals(kv.Value, call))
                {
                    _callsByJoinKey.TryRemove(kv.Key, out _);
                }
            }
        }
    }

    /// <summary>Extract the meeting identifiers embedded in a Teams join URL.</summary>
    private static (string ChatThreadId, string? OrganizerId, string? TenantId, string? MessageId) ParseJoinUrl(string joinUrl)
    {
        // Format: https://teams.microsoft.com/l/meetup-join/{threadId}/{messageId}?context={"Tid":"...","Oid":"..."}
        var decoded = HttpUtility.UrlDecode(joinUrl);
        var match = JoinUrlRegex().Match(decoded);
        if (!match.Success)
        {
            throw new ArgumentException("Unrecognized Teams meeting join URL.", nameof(joinUrl));
        }

        var threadId = HttpUtility.UrlDecode(match.Groups["thread"].Value);
        var messageId = match.Groups["message"].Success ? match.Groups["message"].Value : "0";

        string? tid = null, oid = null;
        var contextMatch = Regex.Match(decoded, "\"Tid\"\\s*:\\s*\"(?<tid>[^\"]+)\"");
        if (contextMatch.Success) tid = contextMatch.Groups["tid"].Value;
        var oidMatch = Regex.Match(decoded, "\"Oid\"\\s*:\\s*\"(?<oid>[^\"]+)\"");
        if (oidMatch.Success) oid = oidMatch.Groups["oid"].Value;

        return (threadId, oid, tid, messageId);
    }

    [GeneratedRegex(@"meetup-join/(?<thread>[^/]+)(/(?<message>[^/?]+))?")]
    private static partial Regex JoinUrlRegex();

    public void Dispose()
    {
        foreach (var handler in _callHandlers.Values)
        {
            handler.Dispose();
        }
        Client.Dispose();
    }
}
