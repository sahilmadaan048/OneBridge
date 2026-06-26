using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TeamsMeetingAgent.AI;
using TeamsMeetingAgent.AI.Tools;
using TeamsMeetingAgent.Diagnostics;
using TeamsMeetingAgent.Media;

namespace TeamsMeetingAgent.Configuration;

/// <summary>Shared DI registration used by both the local agent and the Teams bot host.</summary>
public static class ServiceRegistration
{
    public static IServiceCollection AddAgentConfiguration(this IServiceCollection services, IConfiguration config)
    {
        services.Configure<BotOptions>(config.GetSection(BotOptions.SectionName));
        services.Configure<SpeechOptions>(config.GetSection(SpeechOptions.SectionName));
        services.Configure<AzureOpenAIOptions>(config.GetSection(AzureOpenAIOptions.SectionName));
        services.Configure<AzureAISearchOptions>(config.GetSection(AzureAISearchOptions.SectionName));
        services.Configure<WebSearchOptions>(config.GetSection(WebSearchOptions.SectionName));
        services.Configure<TranslatorOptions>(config.GetSection(TranslatorOptions.SectionName));
        services.Configure<FeatureFlags>(config.GetSection(FeatureFlags.SectionName));
        services.Configure<HubOptions>(config.GetSection(HubOptions.SectionName));
        return services;
    }

    public static IServiceCollection AddAgentBrain(this IServiceCollection services)
    {
        services.AddHttpClient();
        services.AddSingleton<AzureSearchTool>();
        services.AddSingleton<WebSearchTool>();
        services.AddSingleton<GraphTool>();
        services.AddSingleton<IAssistantService, AssistantService>();
        services.AddSingleton<IncognitoPolicy>();
        services.AddSingleton<LatencyMetrics>();
        services.AddTransient<SpeechService>(); // one recognizer/synth per session
        return services;
    }
}
