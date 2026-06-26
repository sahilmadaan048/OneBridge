using Microsoft.AspNetCore.Mvc;
using TeamsMeetingAgent.Diagnostics;

namespace TeamsMeetingAgent.Controllers;

/// <summary>Exposes recent agent activity (heard / question / answer) for live observation.</summary>
[ApiController]
[Route("activity")]
public sealed class ActivityController : ControllerBase
{
    private readonly ActivityLog _activity;

    public ActivityController(ActivityLog activity) => _activity = activity;

    /// <summary>GET /activity?count=50&format=text|json — recent activity, oldest first.</summary>
    [HttpGet]
    public IActionResult Get([FromQuery] int count = 50, [FromQuery] string format = "text")
    {
        var entries = _activity.Recent(count);
        if (string.Equals(format, "json", StringComparison.OrdinalIgnoreCase))
        {
            return Ok(entries);
        }
        return Content(string.Join('\n', entries) + "\n", "text/plain");
    }
}
