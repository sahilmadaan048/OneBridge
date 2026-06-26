using System.Security.Cryptography.X509Certificates;
using TeamsMeetingAgent.Bot;
using TeamsMeetingAgent.Configuration;
using TeamsMeetingAgent.Diagnostics;
using TeamsMeetingAgent.Media;
using TeamsMeetingAgent.Realtime;

// =================================================================================================
//  Teams Meeting Bot host — joins a Teams meeting as a participant ("3rd person"), listens to the
//  live audio, and answers your spoken questions out loud.
//
//  Requires a Windows host with public signaling (443) + media (8445) ports and a TLS cert,
//  an Entra app with Calls.AccessMedia.All + Calls.JoinGroupCall.All, and an Azure Bot (Calling).
//
//  Run:  dotnet run --project src/Agent.Teams
//  Join: POST { "joinUrl": "<teams meeting link>" } to https://<host>/joinCall
// =================================================================================================

var builder = WebApplication.CreateBuilder(args);

// P4-T2: load secrets from Azure Key Vault (via Managed Identity) when configured. Secret names map
// to config keys with "--" as the section separator (e.g. "Speech--Key" -> Speech:Key). Skipped in
// local dev where KeyVault:Uri is empty and placeholder/AAD auth is used instead.
var keyVaultUri = builder.Configuration["KeyVault:Uri"];
if (!string.IsNullOrWhiteSpace(keyVaultUri))
{
    builder.Configuration.AddAzureKeyVault(new Uri(keyVaultUri), new Azure.Identity.DefaultAzureCredential());
}

builder.Services.AddAgentConfiguration(builder.Configuration);
builder.Services.AddAgentBrain();
builder.Services.AddSingleton<ActivityLog>();
builder.Services.AddSingleton<TranslatorSessionRegistry>();
builder.Services.AddSingleton<RealtimeHub>();
builder.Services.AddSingleton<HubTokenValidator>();
builder.Services.AddHttpClient<TranslationService>();
builder.Services.AddSingleton<IBotService, BotService>();
builder.Services.AddControllers();

// Kestrel listens on the public signaling port with the TLS cert loaded by thumbprint.
builder.WebHost.ConfigureKestrel((context, serverOptions) =>
{
    var bot = context.Configuration.GetSection(BotOptions.SectionName).Get<BotOptions>()!;
    serverOptions.ListenAnyIP(bot.CallSignalingPort, listen =>
    {
        listen.UseHttps(LoadCertificate(bot.CertificateThumbprint));
    });
});

static X509Certificate2 LoadCertificate(string thumbprint)
{
    using var store = new X509Store(StoreName.My, StoreLocation.LocalMachine);
    store.Open(OpenFlags.ReadOnly);
    var clean = thumbprint.Replace(" ", string.Empty).Replace("\u200e", string.Empty).Trim();
    var matches = store.Certificates.Find(X509FindType.FindByThumbprint, clean, validOnly: false);
    if (matches.Count == 0)
    {
        throw new InvalidOperationException($"TLS certificate with thumbprint '{clean}' not found in LocalMachine\\My.");
    }
    return matches[0];
}

var app = builder.Build();

// Eagerly construct the bot so it registers its notification URL + media platform at startup.
_ = app.Services.GetRequiredService<IBotService>();

// §5: leave the meeting only when the LAST hub connection closes (ref-counted), with a short grace
// period so a page refresh / reconnect doesn't bounce the bot out and back in.
{
    var hub = app.Services.GetRequiredService<RealtimeHub>();
    var bot = app.Services.GetRequiredService<IBotService>();
    System.Threading.Timer? leaveTimer = null;
    var gate = new object();
    // A new connection cancels any pending "leave when idle" (e.g. stop + restart, or a reconnect).
    hub.Connected += () =>
    {
        lock (gate) { leaveTimer?.Dispose(); leaveTimer = null; }
    };
    hub.AllDisconnected += () =>
    {
        lock (gate)
        {
            leaveTimer?.Dispose();
            leaveTimer = new System.Threading.Timer(async _ =>
            {
                try { await bot.LeaveActiveAsync(); } catch { /* best effort */ }
            }, null, TimeSpan.FromSeconds(20), Timeout.InfiniteTimeSpan);
        }
        return Task.CompletedTask;
    };
}

app.UseWebSockets();

// Realtime hub for Translator pages (per-user roster + private translations).
app.Map("/hub", async context =>
{
    if (!context.WebSockets.IsWebSocketRequest)
    {
        context.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }
    // P4-T1: validate the short-lived hub token (enforced when Hub:RequireAuth is on).
    var validator = context.RequestServices.GetRequiredService<HubTokenValidator>();
    var token = context.Request.Query["access_token"].ToString();
    if (!validator.TryValidate(token, out _, out var userId))
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return;
    }
    var hub = context.RequestServices.GetRequiredService<RealtimeHub>();
    using var socket = await context.WebSockets.AcceptWebSocketAsync();
    await hub.HandleAsync(socket, userId);
});

app.MapControllers();
app.MapGet("/", () => "Teams Meeting Voice Agent is running. POST a join URL to /joinCall.");

// P4-T5: lightweight health probe for load balancers / autoscale (content-free).
app.MapGet("/healthz", (IBotService bot) => Results.Ok(new { status = "ok", activeCalls = bot.ActiveCalls }));

app.Run();
