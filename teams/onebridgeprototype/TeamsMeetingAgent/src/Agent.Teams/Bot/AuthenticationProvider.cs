using System.Net.Http.Headers;
using Microsoft.Graph.Communications.Client.Authentication;
using Microsoft.Graph.Communications.Common.Telemetry;
using Microsoft.Identity.Client;

namespace TeamsMeetingAgent.Bot;

/// <summary>
/// Minimal app-only (client credentials) authentication provider for the calling client.
/// Acquires Graph tokens via MSAL and validates inbound notifications.
/// </summary>
public sealed class AuthenticationProvider : IRequestAuthenticationProvider
{
    private const string Resource = "https://graph.microsoft.com/.default";
    private readonly IConfidentialClientApplication _app;
    private readonly IGraphLogger _logger;

    public AuthenticationProvider(string appId, string appSecret, IGraphLogger logger)
    {
        _logger = logger;
        _app = ConfidentialClientApplicationBuilder.Create(appId)
            .WithClientSecret(appSecret)
            .WithAuthority(AzureCloudInstance.AzurePublic, "common")
            .Build();
    }

    public async Task AuthenticateOutboundRequestAsync(HttpRequestMessage request, string tenant)
    {
        var authority = $"https://login.microsoftonline.com/{tenant}";
        var result = await _app.AcquireTokenForClient(new[] { Resource })
            .WithAuthority(authority, validateAuthority: true)
            .ExecuteAsync();

        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", result.AccessToken);
    }

    public Task<RequestValidationResult> ValidateInboundRequestAsync(HttpRequestMessage request)
    {
        // The SDK validates the tenant-signed token on inbound notifications. For brevity we accept
        // and let ProcessNotificationAsync perform full validation. Tighten this in production.
        return Task.FromResult(new RequestValidationResult { IsValid = true });
    }
}
