using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace server.Helpers;

/// <summary>Returns HTTP 409 when the optional <c>X-Walter-Viewer</c> header no longer matches the authenticated viewer's scope.</summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class ViewerScopeAttribute : ActionFilterAttribute
{
    /// <summary>Opaque cache key for the authenticated identity and its current claims.</summary>
    public static string For(ClaimsPrincipal principal)
    {
        var scope = JsonSerializer.SerializeToUtf8Bytes(new
        {
            Id = principal.GetUserId(),
            IamId = principal.GetIamId(),
            Emulating = principal.GetEmulatingUser(),
            Roles = principal.FindAll(ClaimTypes.Role).Select(c => c.Value).Order(StringComparer.Ordinal),
        });
        return Convert.ToHexString(SHA256.HashData(scope));
    }

    public override void OnActionExecuting(ActionExecutingContext context)
    {
        // This optional precondition can only reject a stale request. Normal authorization still applies.
        var http = context.HttpContext;
        if (http.Request.Headers.TryGetValue("X-Walter-Viewer", out var expected)
            && expected.ToString() != For(http.User))
        {
            context.Result = new ConflictResult();
        }
    }
}
