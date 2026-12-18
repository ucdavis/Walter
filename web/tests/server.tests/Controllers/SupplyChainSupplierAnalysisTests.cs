using System.Security.Claims;
using System.Text.Json;
using Json.Schema;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using server.core.Domain;
using Server.Controllers;

namespace server.tests.Controllers;

public sealed class SupplyChainSupplierAnalysisTests
{
    [Fact]
    public void Picker_envelope_is_valid_for_multiple_or_no_matches()
    {
        var output = JsonSchema.FromText(SupplySupplierTool.Build().DataSchema.ToJsonString());
        foreach (var count in new[] { 0, 2 })
        {
            var result = new {
                data = Enumerable.Range(1, count).Select(i => new { supplierNumber = i.ToString(), supplier = $"Supplier {i}" }),
                display = new { kind = "supplier-matches", visibility = "inline", props = new { }, suppressAssistantText = true }
            };
            Assert.True(output.Evaluate(JsonSerializer.SerializeToElement(result)).IsValid);
        }
    }

    [Fact]
    public async Task Evidence_and_analysis_require_explicit_financial_viewer_access()
    {
        var controller = Controller(Role.Names.Admin);
        Assert.IsType<ForbidResult>(await controller.SupplierAnalysis(null!, default, "name"));
        Assert.IsType<ForbidResult>(await controller.SupplierEvidence(null!, default, "100", 123));
    }

    [Fact]
    public async Task Invalid_queries_do_not_reach_the_datamart()
    {
        var controller = Controller(Role.Names.FinancialViewer);
        Assert.IsType<BadRequestResult>(await controller.SupplierAnalysis(null!, default, "name", limit: 31));
        Assert.IsType<BadRequestResult>(await controller.SupplierAnalysis(null!, default, "name", orderBy: "volume"));
        Assert.IsType<BadRequestResult>(await controller.SupplierEvidence(null!, default, "100", -3));
    }

    private static SupplyChainController Controller(string role) =>
        new(NullLogger<SupplyChainController>.Instance) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext {
                User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, role)], "Test"))
            } }
        };
}
