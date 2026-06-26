using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using TeamsMeetingAgent.Configuration;
using TeamsMeetingAgent.Local;

// =================================================================================================
//  Local Voice Agent — runs entirely on your machine (default mic + speakers).
//  Proves the full brain end-to-end: STT -> Azure OpenAI (+ tools) -> TTS, with low-latency
//  streaming and barge-in. No Teams or cloud bot infrastructure required.
//
//  Run:  dotnet run --project src/Agent.Core
//  Then say:  "hey agent, <your question>"
// =================================================================================================

// Use the app's base directory as the content root so appsettings.json is found no matter
// which folder you launch `dotnet run` from.
var builder = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings
{
    Args = args,
    ContentRootPath = AppContext.BaseDirectory,
});
builder.Services.AddAgentConfiguration(builder.Configuration);
builder.Services.AddAgentBrain();
builder.Services.AddSingleton<LocalVoiceAgent>();

using var host = builder.Build();
using var cts = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };

await host.Services.GetRequiredService<LocalVoiceAgent>().RunAsync(cts.Token);
