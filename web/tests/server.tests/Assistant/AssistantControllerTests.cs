using System.Reflection;
using System.Security.Claims;
using System.Text.Json.Nodes;
using FluentAssertions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.FeatureManagement;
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
    public async Task Returns_404_and_creates_no_session_when_the_flag_is_off()
    {
        var sessions = new CapturingSessionService();
        var controller = CreateController(sessions, enabled: false);

        var result = await controller.CreateProjectionSession(default);

        result.Should().BeOfType<NotFoundResult>();
        sessions.Definition.Should().BeNull();
    }

    [Fact]
    public async Task Returns_503_when_the_assistant_is_not_configured()
    {
        var result = await CreateController(sessions: null).CreateProjectionSession(default);

        result.Should().BeOfType<ObjectResult>().Which.StatusCode.Should().Be(StatusCodes.Status503ServiceUnavailable);
    }

    [Fact]
    public async Task Creates_the_session_for_the_signed_in_user_with_the_two_browser_tools()
    {
        var sessions = new CapturingSessionService();

        var result = await CreateController(sessions).CreateProjectionSession(default);

        result.Should().BeOfType<OkObjectResult>();
        sessions.Definition!.UserReference.Should().Be(UserId.ToString());
        sessions.Definition.Instructions.Should().Be(ProjectionAssistant.Instructions);
        sessions.Definition.Tools.Select(t => (t.Name, t.Execution, t.Risk, t.NeedsApproval)).Should().Equal(
            (ProjectionAssistant.ReadProjection, CaesAiToolExecution.Client, CaesAiToolRisk.Read, false),
            (ProjectionAssistant.ProposeChanges, CaesAiToolExecution.Client, CaesAiToolRisk.Ui, false));
    }

    [Fact]
    public async Task Returns_503_when_caes_ai_is_unreachable()
    {
        var sessions = new CapturingSessionService { Error = new HttpRequestException("down") };

        var result = await CreateController(sessions).CreateProjectionSession(default);

        result.Should().BeOfType<ObjectResult>().Which.StatusCode.Should().Be(StatusCodes.Status503ServiceUnavailable);
    }

    [Fact]
    public void Every_tool_fits_the_limits_caes_ai_enforces()
    {
        ProjectionAssistant.Instructions.Length.Should().BeLessThanOrEqualTo(16_384);
        ProjectionAssistant.Tools().Should().OnlyContain(t => t.Description.Length <= 1_024);
    }

    /// <summary>OpenAI strict mode sends every property, so an optional one must be required and nullable.</summary>
    [Fact]
    public void Every_object_schema_requires_all_of_its_properties()
    {
        var objects = ProjectionAssistant.Tools()
            .SelectMany(t => Objects(t.InputSchema).Concat(Objects(t.DataSchema)))
            .ToList();

        objects.Count.Should().BeGreaterThan(12);
        foreach (var schema in objects)
        {
            var properties = schema["properties"]!.AsObject().Select(p => p.Key);
            var required = schema["required"]?.AsArray().Select(r => r!.GetValue<string>()) ?? [];
            required.Should().BeEquivalentTo(properties);
            schema["additionalProperties"]!.GetValue<bool>().Should().BeFalse();
        }
    }

    private static IEnumerable<JsonObject> Objects(JsonNode? node) => node switch
    {
        JsonObject o => (o["properties"] is JsonObject ? new[] { o } : [])
            .Concat(o.SelectMany(p => Objects(p.Value))),
        JsonArray a => a.SelectMany(Objects),
        _ => [],
    };

    private static AssistantController CreateController(ICaesAiSessionService? sessions, bool enabled = true)
    {
        var services = new ServiceCollection();
        if (sessions is not null) services.AddSingleton(sessions);
        return new(services.BuildServiceProvider(), new FakeFeatureManager(enabled), NullLogger<AssistantController>.Instance)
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
    }

    private sealed class FakeFeatureManager(bool enabled) : IFeatureManager
    {
        public Task<bool> IsEnabledAsync(string feature) =>
            Task.FromResult(enabled && feature == UiFeatureNames.ProjectionAssistant);

        public Task<bool> IsEnabledAsync<TContext>(string feature, TContext context) => IsEnabledAsync(feature);

        public IAsyncEnumerable<string> GetFeatureNamesAsync() => throw new NotSupportedException();
    }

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
