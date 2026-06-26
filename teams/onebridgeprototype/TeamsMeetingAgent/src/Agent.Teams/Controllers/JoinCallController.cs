using Microsoft.AspNetCore.Mvc;
using TeamsMeetingAgent.Bot;
using TeamsMeetingAgent.Models;

namespace TeamsMeetingAgent.Controllers;

/// <summary>Endpoint to make the bot join a meeting. Protect this in production.</summary>
[ApiController]
[Route("joinCall")]
public sealed class JoinCallController : ControllerBase
{
    private readonly IBotService _bot;
    private readonly ILogger<JoinCallController> _logger;

    public JoinCallController(IBotService bot, ILogger<JoinCallController> logger)
    {
        _bot = bot;
        _logger = logger;
    }

    [HttpPost]
    public async Task<IActionResult> Post([FromBody] JoinCallRequest request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.JoinUrl))
        {
            return BadRequest(new { error = "joinUrl is required." });
        }

        try
        {
            var call = await _bot.JoinMeetingAsync(request.JoinUrl, cancellationToken);
            _logger.LogInformation("Joined meeting, call id {CallId}", call.Id);
            return Ok(new { callId = call.Id });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to join meeting");
            return StatusCode(500, new { error = ex.Message });
        }
    }
}
