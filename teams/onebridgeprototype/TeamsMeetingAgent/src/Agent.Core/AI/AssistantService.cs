using System.ClientModel;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Azure.AI.OpenAI;
using Azure.Identity;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using OpenAI.Chat;
using TeamsMeetingAgent.AI.Tools;
using TeamsMeetingAgent.Configuration;

namespace TeamsMeetingAgent.AI;

/// <summary>
/// Azure OpenAI tool-calling loop. The model decides when to call Azure AI Search,
/// the web, or Microsoft Graph, then produces a spoken-style answer.
/// </summary>
public sealed class AssistantService : IAssistantService
{
    private const string SystemPrompt =
        "You are a friendly, natural-sounding voice assistant having a real-time spoken conversation " +
        "with the user. The user's words reach you as speech-to-text, so you CAN understand what they " +
        "say — never claim you can't hear or see; just respond naturally. Keep replies short and " +
        "conversational (usually 1-2 sentences) because they are spoken aloud. Use the conversation " +
        "history for context and remember what was said earlier. Use the available tools to look up " +
        "enterprise knowledge (Azure AI Search), the public web, or Microsoft 365 data (Graph) only when " +
        "the question actually needs it. If you are unsure, say so briefly. Never read out URLs, code, or markdown.";

    private readonly ChatClient _chat;
    private readonly AzureSearchTool _search;
    private readonly WebSearchTool _web;
    private readonly GraphTool _graph;
    private readonly ILogger<AssistantService> _logger;

    public AssistantService(
        IOptions<AzureOpenAIOptions> options,
        AzureSearchTool search,
        WebSearchTool web,
        GraphTool graph,
        ILogger<AssistantService> logger)
    {
        var o = options.Value;
        var endpoint = new Uri(o.Endpoint);
        // Prefer Microsoft Entra (AAD) auth; fall back to an API key only if one is supplied.
        var client = string.IsNullOrWhiteSpace(o.Key) || o.Key.Contains('<')
            ? new AzureOpenAIClient(endpoint, new DefaultAzureCredential())
            : new AzureOpenAIClient(endpoint, new ApiKeyCredential(o.Key));
        _chat = client.GetChatClient(o.Deployment);
        _search = search;
        _web = web;
        _graph = graph;
        _logger = logger;
    }

    public async Task<string> AnswerAsync(string question, string meetingContext, CancellationToken cancellationToken = default)
    {
        var messages = new List<ChatMessage>
        {
            new SystemChatMessage(SystemPrompt),
            new SystemChatMessage($"Conversation so far:\n{meetingContext}"),
            new UserChatMessage(question),
        };

        var chatOptions = new ChatCompletionOptions
        {
            Tools = { SearchToolDef, WebToolDef, GraphToolDef },
        };

        // Tool-calling loop (bounded to avoid runaway calls).
        for (var iteration = 0; iteration < 5; iteration++)
        {
            ChatCompletion completion = await _chat.CompleteChatAsync(messages, chatOptions, cancellationToken);

            if (completion.FinishReason != ChatFinishReason.ToolCalls)
            {
                return completion.Content.Count > 0
                    ? completion.Content[0].Text
                    : "Sorry, I didn't catch that.";
            }

            messages.Add(new AssistantChatMessage(completion));

            foreach (ToolChatMessage toolResult in await ExecuteToolCallsAsync(completion.ToolCalls, cancellationToken))
            {
                messages.Add(toolResult);
            }
        }

        return "Sorry, I'm having trouble finding that right now.";
    }

    private async Task<IEnumerable<ToolChatMessage>> ExecuteToolCallsAsync(
        IReadOnlyList<ChatToolCall> toolCalls, CancellationToken cancellationToken)
    {
        var results = new List<ToolChatMessage>();
        foreach (var call in toolCalls)
        {
            try
            {
                using var args = JsonDocument.Parse(call.FunctionArguments);
                var query = args.RootElement.TryGetProperty("query", out var q) ? q.GetString() ?? string.Empty : string.Empty;

                var output = call.FunctionName switch
                {
                    "searchAzureAiSearch" => await _search.SearchAsync(query, cancellationToken),
                    "webSearch" => await _web.SearchAsync(query, cancellationToken),
                    "queryMicrosoftGraph" => await _graph.QueryAsync(query, cancellationToken),
                    _ => "Unknown tool.",
                };
                results.Add(new ToolChatMessage(call.Id, output));
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Tool {Tool} failed", call.FunctionName);
                results.Add(new ToolChatMessage(call.Id, $"Tool error: {ex.Message}"));
            }
        }
        return results;
    }

    public async IAsyncEnumerable<string> AnswerStreamingAsync(
        string question,
        string meetingContext,
        [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        var messages = new List<ChatMessage>
        {
            new SystemChatMessage(SystemPrompt),
            new SystemChatMessage($"Conversation so far:\n{meetingContext}"),
            new UserChatMessage(question),
        };

        var chatOptions = new ChatCompletionOptions
        {
            Tools = { SearchToolDef, WebToolDef, GraphToolDef },
        };

        for (var iteration = 0; iteration < 5; iteration++)
        {
            var sentence = new StringBuilder();
            var toolCalls = new SortedDictionary<int, ToolCallBuilder>();
            ChatFinishReason? finishReason = null;

            await foreach (var update in _chat.CompleteChatStreamingAsync(messages, chatOptions, cancellationToken))
            {
                if (update.FinishReason is not null)
                {
                    finishReason = update.FinishReason;
                }

                foreach (var part in update.ContentUpdate)
                {
                    if (string.IsNullOrEmpty(part.Text)) continue;
                    sentence.Append(part.Text);

                    // Flush on sentence boundaries so TTS can start immediately.
                    if (EndsSentence(part.Text) && sentence.Length > 12)
                    {
                        yield return sentence.ToString().Trim();
                        sentence.Clear();
                    }
                }

                foreach (var tcu in update.ToolCallUpdates)
                {
                    if (!toolCalls.TryGetValue(tcu.Index, out var b))
                    {
                        b = new ToolCallBuilder();
                        toolCalls[tcu.Index] = b;
                    }
                    if (!string.IsNullOrEmpty(tcu.ToolCallId)) b.Id = tcu.ToolCallId;
                    if (!string.IsNullOrEmpty(tcu.FunctionName)) b.Name = tcu.FunctionName;
                    if (tcu.FunctionArgumentsUpdate is not null)
                    {
                        b.Arguments.Append(tcu.FunctionArgumentsUpdate.ToString());
                    }
                }
            }

            if (finishReason == ChatFinishReason.ToolCalls && toolCalls.Count > 0)
            {
                var calls = toolCalls.Values
                    .Select(b => ChatToolCall.CreateFunctionToolCall(b.Id, b.Name, BinaryData.FromString(b.Arguments.ToString())))
                    .ToList();

                messages.Add(new AssistantChatMessage(calls));
                foreach (var result in await ExecuteToolCallsAsync(calls, cancellationToken))
                {
                    messages.Add(result);
                }
                continue; // ask the model again, now grounded with tool results
            }

            if (sentence.Length > 0)
            {
                yield return sentence.ToString().Trim();
            }
            yield break;
        }
    }

    private static bool EndsSentence(string text)
        => text.Contains('.') || text.Contains('!') || text.Contains('?') ||
           text.Contains('\n') || text.Contains(':') || text.Contains(';');

    private sealed class ToolCallBuilder
    {
        public string Id { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public StringBuilder Arguments { get; } = new();
    }

    private static readonly ChatTool SearchToolDef = ChatTool.CreateFunctionTool(
        "searchAzureAiSearch",
        "Search the enterprise/private knowledge base (Azure AI Search) for grounded information.",
        BinaryData.FromString("""
        { "type": "object", "properties": { "query": { "type": "string", "description": "What to look up" } }, "required": ["query"] }
        """));

    private static readonly ChatTool WebToolDef = ChatTool.CreateFunctionTool(
        "webSearch",
        "Search the public internet for current/general information.",
        BinaryData.FromString("""
        { "type": "object", "properties": { "query": { "type": "string", "description": "Web search query" } }, "required": ["query"] }
        """));

    private static readonly ChatTool GraphToolDef = ChatTool.CreateFunctionTool(
        "queryMicrosoftGraph",
        "Look up Microsoft 365 data (files, mail, calendar, people) via Microsoft Graph.",
        BinaryData.FromString("""
        { "type": "object", "properties": { "query": { "type": "string", "description": "Natural language Graph lookup" } }, "required": ["query"] }
        """));
}
