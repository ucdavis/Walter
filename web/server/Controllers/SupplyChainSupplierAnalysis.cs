using Microsoft.AspNetCore.Mvc;
using server.core.Domain;
using server.core.Services;

namespace Server.Controllers;

public sealed partial class SupplyChainController
{
    [HttpGet("/api/supply-chain/product-supplier")]
    public async Task<IActionResult> ProductSupplier([FromServices] DatamartService db, CancellationToken ct,
        [FromQuery] string? supplier, [FromQuery] string? query, [FromQuery] string? baseQuery = null)
    {
        if (!User.IsInRole(Role.Names.FinancialViewer)) return Forbid();
        if (string.IsNullOrWhiteSpace(supplier) || supplier.Length > 100 ||
            SupplyProductSearch.Parse(query, baseQuery) is not { } search) return BadRequest();
        return Ok(await db.ResolveProductSupplierAsync(supplier.Trim(), search, ct));
    }

    [HttpGet("/api/supply-chain/supplier-analysis")]
    public async Task<IActionResult> SupplierAnalysis([FromServices] DatamartService db, CancellationToken ct,
        [FromQuery] string? supplier, [FromQuery] string orderBy = "lineCount", [FromQuery] int limit = 5,
        [FromQuery] bool includeExamples = false)
    {
        if (!User.IsInRole(Role.Names.FinancialViewer)) return Forbid();
        if (string.IsNullOrWhiteSpace(supplier) || supplier.Length > 100 || orderBy is not ("lineCount" or "amount")
            || limit is < 1 or > 30) return BadRequest();

        var resolution = await db.ResolveSupplySupplierAsync(supplier.Trim(), ct);
        if (resolution.Match is not { } match)
            return Ok(new { status = resolution.Choices.Count == 0 ? "No matching supplier." : "Confirm the supplier name or number.", choices = resolution.Choices });
        var summary = await db.GetSupplySummaryAsync(match.SupplierNumber, ct);
        if (summary == null) return NotFound();
        var ranked = orderBy == "lineCount" ? summary.Categories.OrderByDescending(c => c.LineCount)
            : summary.Categories.OrderByDescending(c => c.Amount);
        var categories = ranked.ThenBy(c => c.CategoryCode, StringComparer.Ordinal).Take(limit).ToList();
        IReadOnlyList<SupplierExample> examples = includeExamples ? await db.GetSupplierExamplesAsync(match.SupplierNumber, ct) : [];
        return Ok(new { summary.Supplier, summary.SupplierNumber, summary.LineCount, summary.Amount, orderBy,
            categoryCount = summary.Categories.Count, categories, examples });
    }

    [HttpGet("/api/supply-chain/supplier-evidence")]
    public async Task<IActionResult> SupplierEvidence([FromServices] DatamartService db, CancellationToken ct,
        [FromQuery] string? supplierNumber, [FromQuery] int rowId)
    {
        if (!User.IsInRole(Role.Names.FinancialViewer)) return Forbid();
        if (string.IsNullOrWhiteSpace(supplierNumber) || supplierNumber.Length > 100 || rowId < 1) return BadRequest();
        var line = await db.GetSupplierEvidenceRowAsync(supplierNumber, rowId, ct);
        return line == null ? NotFound() : Ok(line);
    }
}
