using Azure.Identity;
using Microsoft.Extensions.Options;
using Microsoft.Graph;
using TeamsMeetingAgent.Configuration;

namespace TeamsMeetingAgent.AI.Tools;

/// <summary>
/// Looks up Microsoft 365 data via Microsoft Graph using app-only (client credentials) auth.
/// This is a deliberately small example (search of the signed-in tenant's files); extend with
/// mail/calendar/people endpoints as needed.
/// </summary>
public sealed class GraphTool
{
    private readonly GraphServiceClient? _graph;

    public GraphTool(IOptions<BotOptions> options)
    {
        // Microsoft Entra (AAD) auth. With `az login` this uses your identity; in Azure it uses the
        // host's managed identity. The identity needs the appropriate Microsoft Graph permissions.
        _graph = new GraphServiceClient(new DefaultAzureCredential(), new[] { "https://graph.microsoft.com/.default" });
    }

    public async Task<string> QueryAsync(string query, CancellationToken cancellationToken)
    {
        if (_graph is null)
        {
            return "Microsoft Graph is not configured.";
        }

        try
        {
            // Example: search drive items across the tenant via the Graph search API.
            var results = await _graph.Search.Query.PostAsQueryPostResponseAsync(
                new Microsoft.Graph.Search.Query.QueryPostRequestBody
                {
                    Requests = new()
                    {
                        new()
                        {
                            EntityTypes = new() { Microsoft.Graph.Models.EntityType.DriveItem },
                            Query = new() { QueryString = query },
                            Size = 3,
                        },
                    },
                },
                cancellationToken: cancellationToken);

            var hits = results?.Value?
                .SelectMany(r => r.HitsContainers ?? new())
                .SelectMany(c => c.Hits ?? new())
                .Select(h => h.Summary)
                .Where(s => !string.IsNullOrWhiteSpace(s))
                .ToList();

            return hits is { Count: > 0 }
                ? string.Join("\n---\n", hits)
                : "No Microsoft 365 results found.";
        }
        catch (Exception ex)
        {
            return $"Graph lookup failed: {ex.Message}";
        }
    }
}
