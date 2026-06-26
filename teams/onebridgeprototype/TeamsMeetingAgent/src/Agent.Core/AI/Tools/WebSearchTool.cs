using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using TeamsMeetingAgent.Configuration;

namespace TeamsMeetingAgent.AI.Tools;

/// <summary>Performs a public web search (Bing-compatible API) and returns concise snippets.</summary>
public sealed class WebSearchTool
{
    private readonly HttpClient _http;
    private readonly WebSearchOptions _options;

    public WebSearchTool(IHttpClientFactory httpClientFactory, IOptions<WebSearchOptions> options)
    {
        _http = httpClientFactory.CreateClient(nameof(WebSearchTool));
        _options = options.Value;
    }

    public async Task<string> SearchAsync(string query, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(_options.Key) || _options.Key.Contains("<", StringComparison.Ordinal))
        {
            return "Web search is not configured.";
        }

        var url = $"{_options.Endpoint}?q={Uri.EscapeDataString(query)}&count=3&responseFilter=Webpages";
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.Add("Ocp-Apim-Subscription-Key", _options.Key);

        using var response = await _http.SendAsync(request, cancellationToken);
        response.EnsureSuccessStatusCode();

        await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);

        if (!doc.RootElement.TryGetProperty("webPages", out var webPages) ||
            !webPages.TryGetProperty("value", out var values))
        {
            return "No web results found.";
        }

        var sb = new StringBuilder();
        foreach (var item in values.EnumerateArray())
        {
            var name = item.GetProperty("name").GetString();
            var snippet = item.GetProperty("snippet").GetString();
            sb.AppendLine($"{name}: {snippet}");
        }

        return sb.Length > 0 ? sb.ToString() : "No web results found.";
    }
}
