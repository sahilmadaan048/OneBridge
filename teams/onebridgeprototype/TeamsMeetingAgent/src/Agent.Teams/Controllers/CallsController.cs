using Microsoft.AspNetCore.Http.Extensions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Graph.Communications.Client;
using TeamsMeetingAgent.Bot;

namespace TeamsMeetingAgent.Controllers;

/// <summary>
/// Webhook that receives Microsoft Graph call notifications (call state changes, roster updates,
/// etc.). The Communications SDK validates and dispatches these to the registered call handlers.
/// </summary>
[ApiController]
[Route("api/calls")]
public sealed class CallsController : ControllerBase
{
    private readonly IBotService _bot;

    public CallsController(IBotService bot) => _bot = bot;

    [HttpPost]
    public async Task<IActionResult> OnNotification()
    {
        using var reader = new StreamReader(Request.Body);
        var body = await reader.ReadToEndAsync();

        var requestMessage = new HttpRequestMessage(HttpMethod.Post, Request.GetDisplayUrl())
        {
            Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json"),
        };
        foreach (var header in Request.Headers)
        {
            requestMessage.Headers.TryAddWithoutValidation(header.Key, header.Value.ToArray());
        }

        // The SDK performs token validation and routes the notification to the right call handler.
        var response = await _bot.Client.ProcessNotificationAsync(requestMessage);
        var content = response.Content is null ? string.Empty : await response.Content.ReadAsStringAsync();
        return new ContentResult
        {
            StatusCode = (int)response.StatusCode,
            Content = content,
            ContentType = "application/json",
        };
    }
}
