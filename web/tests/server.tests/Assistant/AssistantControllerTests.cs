using System.Reflection;
using System.Security.Claims;
using FluentAssertions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Identity.Web;
using Server.Assistant;
using Server.Controllers;
using server.Helpers;
using UCDavis.CaesAi.AppSdk;

namespace server.tests.Assistant;

public sealed class AssistantControllerTests
{
    private static readonly Guid UserId = Guid.Parse("11111111-2222-3333-4444-555555555555");

    [Fact]
    public void Requires_the_assistant_policy()
    {
        typeof(AssistantController).GetCustomAttributes<AuthorizeAttribute>(inherit: false)
            .Select(a => a.Policy)
            .Should().Contain(AuthorizationHelper.Policies.CanUseAssistant);
    }

    [Fact]
    public async Task Returns_503_when_the_assistant_is_not_configured()
    {
        var controller = CreateController(new ServiceCollection().BuildServiceProvider());

        var result = await controller.CreateSession(default);

        result.Should().BeOfType<ObjectResult>().Which.StatusCode.Should().Be(StatusCodes.Status503ServiceUnavailable);
    }

    [Fact]
    public async Task Creates_the_session_for_the_signed_in_user_with_the_portfolio_tools()
    {
        var sessions = new CapturingSessionService();
        var controller = CreateController(new ServiceCollection()
            .AddSingleton<ICaesAiSessionService>(sessions)
            .BuildServiceProvider());

        var result = await controller.CreateSession(default);

        result.Should().BeOfType<OkObjectResult>();
        sessions.Definition!.UserReference.Should().Be(UserId.ToString());
        sessions.Definition.Tools.Select(t => t.Name).Should().Equal(
            PortfolioToolManifest.GetMyPortfolio, PortfolioToolManifest.GetProjectDetail, PortfolioToolManifest.GetProjectCosts,
            PortfolioToolManifest.GetProjection);
    }

    [Fact]
    public async Task Returns_503_when_caes_ai_is_unreachable()
    {
        var controller = CreateController(new ServiceCollection()
            .AddSingleton<ICaesAiSessionService>(new CapturingSessionService { Error = new HttpRequestException("down") })
            .BuildServiceProvider());

        var result = await controller.CreateSession(default);

        result.Should().BeOfType<ObjectResult>().Which.StatusCode.Should().Be(StatusCodes.Status503ServiceUnavailable);
    }

    private static AssistantController CreateController(IServiceProvider services) =>
        new(services, NullLogger<AssistantController>.Instance)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(
                        [new Claim(ClaimConstants.ObjectId, UserId.ToString())], "Test")),
                },
            },
        };

    private sealed class CapturingSessionService : ICaesAiSessionService
    {
        public CaesAiSessionDefinition? Definition { get; private set; }
        public Exception? Error { get; init; }

        public Task<BrowserAssistantSessionResponse> CreateSessionAsync(
            CaesAiSessionDefinition definition, CancellationToken cancellationToken)
        {
            Definition = definition;
            if (Error is not null) throw Error;
            return Task.FromResult(new BrowserAssistantSessionResponse(
                CaesAiProtocol.CurrentVersion,
                Guid.NewGuid(),
                "token",
                DateTimeOffset.UtcNow.AddMinutes(30),
                "https://caes-ai.test/chat",
                new EffectiveModelPolicy("model", "none", "none", ["none"]),
                "hash",
                definition.Tools));
        }
    }
}
