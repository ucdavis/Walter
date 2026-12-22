using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace server.Helpers;

/// <summary>Rejects a stale viewer before executing an action or caching another viewer's response.</summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class ViewerScopeAttribute : ActionFilterAttribute
{
    /// <summary>Opaque cache key for the authenticated identity and its current claims.</summary>
    public static string For(ClaimsPrincipal principal, bool includeRoles = true)
    {
        var scope = JsonSerializer.SerializeToUtf8Bytes(new
        {
            Id = principal.GetUserId(),
            IamId = principal.GetIamId(),
            Emulating = principal.GetEmulatingUser(),
            Roles = includeRoles ? principal.FindAll(ClaimTypes.Role).Select(c => c.Value).Order(StringComparer.Ordinal) : null,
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
            // A projection edit already uses 409 for optimistic concurrency. A stale sign-in
            // must not be mistaken for a conflicting edit or retried as a write.
            context.Result = HttpMethods.IsGet(http.Request.Method)
                ? new ConflictResult()
                : new StatusCodeResult(StatusCodes.Status412PreconditionFailed);
        }
    }
}
