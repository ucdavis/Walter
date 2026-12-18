using Microsoft.AspNetCore.Mvc;
using server.core.Domain;
using server.core.Services;

namespace Server.Controllers;

public sealed partial class SupplyChainController
{
    [HttpGet("/api/supply-chain/product-evidence")]
    public async Task<IActionResult> ProductEvidence([FromServices] DatamartService db, CancellationToken ct,
        [FromQuery] string[] terms, [FromQuery] string? supplierNumber = null, [FromQuery] string? categoryCode = null,
        [FromQuery] bool uncategorized = false, [FromQuery] string? refinement = null,
        [FromQuery] string? excludeSupplierNumber = null)
    {
        if (!User.IsInRole(Role.Names.FinancialViewer)) return Forbid();
        if (supplierNumber?.Length > 100 || excludeSupplierNumber?.Length > 100 || categoryCode?.Length > 100 || (uncategorized && categoryCode is not null)
            || SupplyEvidenceSearch.Parse(terms, refinement) is not { } search) return BadRequest();

        return Ok(await db.GetProductEvidenceAsync(search, supplierNumber, categoryCode, uncategorized, ct, excludeSupplierNumber));
    }
}
