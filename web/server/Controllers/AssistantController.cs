using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.FeatureManagement;
using Server.Assistant;
using server.Helpers;
using UCDavis.CaesAi.AppSdk;

namespace Server.Controllers;

[Authorize(Policy = AuthorizationHelper.Policies.CanUseAssistant)]
public sealed class AssistantController(
    IServiceProvider services,
    IFeatureManager features,
    ILogger<AssistantController> logger) : ApiControllerBase
{
    /// <summary>Opens a caes-ai session for changing a projection plan. The plan itself is never sent here.</summary>
    [HttpPost("projection-session")]
    public async Task<IActionResult> CreateProjectionSession(CancellationToken cancellationToken)
    {
        // The flag also gates data use, so the endpoint must refuse and not only hide the button.
        if (!await features.IsEnabledAsync(UiFeatureNames.ProjectionAssistant))
        {
            return NotFound();
        }

        if (services.GetService<ICaesAiSessionService>() is not { } sessions)
        {
            return Problem(
                statusCode: StatusCodes.Status503ServiceUnavailable,
                title: "The assistant service is not configured.");
        }

        var definition = new CaesAiSessionDefinition(
            User.GetUserId().ToString(),
            ProjectionAssistant.Instructions,
            ProjectionAssistant.Tools());

        try
        {
            return Ok(await sessions.CreateSessionAsync(definition, cancellationToken));
        }
        // CaesAiApiException derives from HttpRequestException, so one catch covers both.
        catch (HttpRequestException ex)
        {
            logger.LogWarning("CAES AI session creation failed: {ErrorCode} {StatusCode}",
                (ex as CaesAiApiException)?.Response?.Error.Code, ex.StatusCode);
            return Problem(
                statusCode: StatusCodes.Status503ServiceUnavailable,
                title: "The assistant service is unavailable.");
        }
    }
}
