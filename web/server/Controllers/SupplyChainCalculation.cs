using Microsoft.AspNetCore.Mvc;
using server.core.Domain;
using server.core.Services;

namespace Server.Controllers;

public sealed partial class SupplyChainController
{
    [HttpPost("/api/supply-chain/calculate")]
    public async Task<IActionResult> Calculate([FromBody] SupplyCalculationRequest request, [FromServices] DatamartService db, CancellationToken ct)
    {
        if (!User.IsInRole(Role.Names.FinancialViewer)) return Forbid();
        var result = await db.CalculatePurchasesAsync(request, ct);
        return result is null ? BadRequest() : Ok(result);
    }
}
