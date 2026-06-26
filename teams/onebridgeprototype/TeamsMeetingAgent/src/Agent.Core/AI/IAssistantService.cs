namespace TeamsMeetingAgent.AI;

/// <summary>
/// Orchestrates a turn with the LLM: takes the meeting transcript context and the user's
/// spoken question, lets Azure OpenAI call tools (Azure AI Search, web search, Graph),
/// and returns a concise spoken-style answer.
/// </summary>
public interface IAssistantService
{
    /// <summary>
    /// Answer a question asked during the meeting.
    /// </summary>
    /// <param name="question">The transcribed question directed at the agent.</param>
    /// <param name="meetingContext">Recent rolling transcript of the meeting for grounding.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A short, natural-language answer suitable for text-to-speech.</returns>
    Task<string> AnswerAsync(string question, string meetingContext, CancellationToken cancellationToken = default);

    /// <summary>
    /// Streams the answer in speakable chunks (roughly one sentence at a time) so the agent can
    /// start talking before the full answer is generated — this is the key to low latency.
    /// </summary>
    IAsyncEnumerable<string> AnswerStreamingAsync(string question, string meetingContext, CancellationToken cancellationToken = default);
}
