using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Server.Assistant;
using server.Helpers;
using UCDavis.CaesAi.AppSdk;

namespace Server.Controllers;

[Authorize(Policy = AuthorizationHelper.Policies.CanUseAssistant)]
public sealed class AssistantController(
    IServiceProvider services,
    ILogger<AssistantController> logger) : ApiControllerBase
{
    [HttpPost("session")]
    public async Task<IActionResult> CreateSession(CancellationToken cancellationToken)
    {
        if (services.GetService<ICaesAiSessionService>() is not { } sessions)
        {
            return Problem(
                statusCode: StatusCodes.Status503ServiceUnavailable,
                title: "The assistant service is not configured.");
        }

        // Under emulation this is the emulated user, so tools see what that user would see.
        var definition = new CaesAiSessionDefinition(
            User.GetUserId().ToString(),
            PortfolioAssistant.Instructions,
            PortfolioToolManifest.Build());

        try
        {
            return Ok(await sessions.CreateSessionAsync(definition, cancellationToken));
        }
        // CaesAiApiException derives from HttpRequestException, so one catch covers both.
        catch (HttpRequestException ex)
        {
            logger.LogWarning(ex, "CAES AI session creation failed: {ErrorCode} {StatusCode}",
                (ex as CaesAiApiException)?.Response?.Error.Code, ex.StatusCode);
            return Problem(
                statusCode: StatusCodes.Status503ServiceUnavailable,
                title: "The assistant service is unavailable.");
        }
    }
}
