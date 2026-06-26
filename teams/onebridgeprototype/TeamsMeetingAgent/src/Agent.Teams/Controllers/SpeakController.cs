using Microsoft.AspNetCore.Mvc;
using TeamsMeetingAgent.Bot;

namespace TeamsMeetingAgent.Controllers;

/// <summary>Panel "ask the meeting" button: the bot answers the question and speaks it aloud into
/// the meeting(s) it is currently in. Protect this in production.</summary>
[ApiController]
[Route("speakToMeeting")]
public sealed class SpeakController : ControllerBase
{
    private readonly IBotService _bot;
    private readonly ILogger<SpeakController> _logger;

    public SpeakController(IBotService bot, ILogger<SpeakController> logger)
    {
        _bot = bot;
        _logger = logger;
    }

    [HttpPost]
    public async Task<IActionResult> Post([FromBody] SpeakRequest request)
    {
        if (string.IsNullOrWhiteSpace(request?.Text))
        {
            return BadRequest(new { error = "text is required." });
        }
        if (_bot.ActiveCalls == 0)
        {
            return StatusCode(409, new { error = "The bot is not in a meeting. Start the translator first." });
        }

        try
        {
            await _bot.SpeakToActiveMeetingAsync(request.Text!);
            return Ok(new { ok = true });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "speakToMeeting failed");
            return StatusCode(500, new { error = ex.Message });
        }
    }
}

public sealed class SpeakRequest
{
    public string? Text { get; set; }
}
