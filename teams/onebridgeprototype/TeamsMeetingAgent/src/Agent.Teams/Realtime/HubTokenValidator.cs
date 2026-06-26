using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using TeamsMeetingAgent.Configuration;

namespace TeamsMeetingAgent.Realtime;

/// <summary>
/// Validates short-lived hub access tokens minted by the app backend. Tokens bind a connection to a
/// session/meeting/user and are signed with a shared HMAC key. Format:
/// <c>base64url(payloadJson) "." base64url(HMACSHA256(payloadBase64Url, key))</c>.
/// When <see cref="HubOptions.RequireAuth"/> is false the hub accepts connections without a valid
/// token (best-effort identity parse) so existing flows keep working until auth is enforced.
/// </summary>
public sealed class HubTokenValidator
{
    private readonly HubOptions _options;
    private readonly ILogger<HubTokenValidator> _logger;

    public HubTokenValidator(IOptions<HubOptions> options, ILogger<HubTokenValidator> logger)
    {
        _options = options.Value;
        _logger = logger;
    }

    /// <summary>Decide whether a connection may proceed, surfacing the verified identity when present.</summary>
    public bool TryValidate(string? token, out string? sessionId, out string? userId)
    {
        sessionId = null;
        userId = null;

        if (string.IsNullOrWhiteSpace(token))
        {
            return !_options.RequireAuth; // anonymous allowed only when auth is not enforced
        }

        var parts = token.Split('.');
        // Unsigned token (prototype pairing id or signature-less payload).
        if (parts.Length < 2)
        {
            if (_options.RequireAuth) return false;
            TryReadPayload(parts[0], out sessionId, out userId, out _);
            return true;
        }

        // Signed token: verify HMAC then expiry.
        if (string.IsNullOrWhiteSpace(_options.TokenSigningKey))
        {
            // No key configured: cannot verify. Accept only when auth isn't enforced.
            if (_options.RequireAuth) return false;
            TryReadPayload(parts[0], out sessionId, out userId, out _);
            return true;
        }

        var expectedSig = Sign(parts[0], _options.TokenSigningKey);
        if (!FixedTimeEquals(expectedSig, parts[1]))
        {
            _logger.LogWarning("Hub token signature mismatch");
            return false;
        }
        if (!TryReadPayload(parts[0], out sessionId, out userId, out var exp))
        {
            return false;
        }
        if (exp > 0 && DateTimeOffset.UtcNow.ToUnixTimeSeconds() > exp)
        {
            _logger.LogWarning("Hub token expired");
            return false;
        }
        return true;
    }

    private static bool TryReadPayload(string payloadB64Url, out string? sessionId, out string? userId, out long exp)
    {
        sessionId = null; userId = null; exp = 0;
        try
        {
            var json = Encoding.UTF8.GetString(FromBase64Url(payloadB64Url));
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.TryGetProperty("sid", out var sid) && sid.ValueKind == JsonValueKind.String) sessionId = sid.GetString();
            if (root.TryGetProperty("uid", out var uid) && uid.ValueKind == JsonValueKind.String) userId = uid.GetString();
            if (root.TryGetProperty("exp", out var e) && e.ValueKind == JsonValueKind.Number) exp = e.GetInt64();
            return true;
        }
        catch
        {
            return false;
        }
    }

    private static string Sign(string payloadB64Url, string key)
    {
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(key));
        var sig = hmac.ComputeHash(Encoding.ASCII.GetBytes(payloadB64Url));
        return ToBase64Url(sig);
    }

    private static bool FixedTimeEquals(string a, string b) =>
        CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(a), Encoding.ASCII.GetBytes(b));

    private static string ToBase64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=');

    private static byte[] FromBase64Url(string s)
    {
        var t = s.Replace('-', '+').Replace('_', '/');
        switch (t.Length % 4) { case 2: t += "=="; break; case 3: t += "="; break; }
        return Convert.FromBase64String(t);
    }
}
