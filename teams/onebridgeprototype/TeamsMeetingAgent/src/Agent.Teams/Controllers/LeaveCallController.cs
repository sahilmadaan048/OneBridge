using Microsoft.AspNetCore.Mvc;
using TeamsMeetingAgent.Bot;
using TeamsMeetingAgent.Models;

namespace TeamsMeetingAgent.Controllers;

/// <summary>Endpoint to make the bot leave a meeting. Called when the last translator session ends.</summary>
[ApiController]
[Route("leaveCall")]
public sealed class LeaveCallController : ControllerBase
{
    private readonly IBotService _bot;
    private readonly ILogger<LeaveCallController> _logger;

    public LeaveCallController(IBotService bot, ILogger<LeaveCallController> logger)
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
            await _bot.LeaveMeetingAsync(request.JoinUrl, cancellationToken);
            return Ok(new { ok = true });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to leave meeting");
            return StatusCode(500, new { error = ex.Message });
        }
    }
}
