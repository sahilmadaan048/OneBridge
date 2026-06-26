using Azure;
using Azure.Identity;
using Azure.Search.Documents;
using Azure.Search.Documents.Models;
using Microsoft.Extensions.Options;
using TeamsMeetingAgent.Configuration;

namespace TeamsMeetingAgent.AI.Tools;

/// <summary>Queries an Azure AI Search index and returns the top matching content as plain text.</summary>
public sealed class AzureSearchTool
{
    private readonly SearchClient? _client;

    public AzureSearchTool(IOptions<AzureAISearchOptions> options)
    {
        var o = options.Value;
        if (!string.IsNullOrWhiteSpace(o.Endpoint) && !o.Endpoint.Contains('<'))
        {
            // Prefer Microsoft Entra (AAD) auth; fall back to an API key only if one is supplied.
            _client = string.IsNullOrWhiteSpace(o.Key) || o.Key.Contains('<')
                ? new SearchClient(new Uri(o.Endpoint), o.IndexName, new DefaultAzureCredential())
                : new SearchClient(new Uri(o.Endpoint), o.IndexName, new AzureKeyCredential(o.Key));
        }
    }

    public async Task<string> SearchAsync(string query, CancellationToken cancellationToken)
    {
        if (_client is null)
        {
            return "Azure AI Search is not configured.";
        }

        var response = await _client.SearchAsync<SearchDocument>(
            query,
            new SearchOptions { Size = 3 },
            cancellationToken);

        var snippets = new List<string>();
        await foreach (SearchResult<SearchDocument> result in response.Value.GetResultsAsync())
        {
            // Concatenate string fields from the matching document.
            var text = string.Join(' ', result.Document
                .Select(kv => kv.Value)
                .OfType<string>()
                .Where(v => !string.IsNullOrWhiteSpace(v)));
            if (!string.IsNullOrWhiteSpace(text))
            {
                snippets.Add(text.Length > 600 ? text[..600] : text);
            }
        }

        return snippets.Count > 0
            ? string.Join("\n---\n", snippets)
            : "No matching results found in the knowledge base.";
    }
}
