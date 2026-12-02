using System.Linq.Expressions;
using System.Security.Claims;
using server.core.Domain;
using Microsoft.EntityFrameworkCore;
using server.core.Data;
using server.core.Services;
using Server.Services;

namespace Server.Demo;

/// <summary>Use the sandbox's persisted Walter users for directory lookups while disconnected from IAM and Graph.</summary>
internal sealed class SandboxDirectory(AppDbContext db) : IGraphService, IIdentityService, IEntraUserAttributeService
{
    private IQueryable<User> Users => db.Users.AsNoTracking().Where(u => u.IsActive);

    public Task<GraphUserPhoto?> GetMePhotoAsync(ClaimsPrincipal principal, CancellationToken ct = default) =>
        Task.FromResult<GraphUserPhoto?>(null);

    public async Task<IReadOnlyList<GraphUserSearchResult>> SearchUsersAsync(ClaimsPrincipal principal, string query, CancellationToken ct = default) =>
        await Users.Where(u => u.DisplayName != null && u.DisplayName.Contains(query) || u.Email != null && u.Email.Contains(query))
            .OrderBy(u => u.DisplayName).Take(5).Select(u => new GraphUserSearchResult(u.Id.ToString(), u.DisplayName, u.Email)).ToArrayAsync(ct);

    private static readonly Expression<Func<User, GraphUserProfile>> Profile =
        u => new GraphUserProfile(u.Id.ToString(), u.DisplayName, u.Email, u.IamId);

    public async Task<IReadOnlyList<GraphUserProfile>> FindEligibleUsersByIamIdAsync(ClaimsPrincipal principal, string iamId, CancellationToken ct = default) =>
        await Users.Where(u => u.IamId == iamId)
            .Select(Profile).Take(2).ToArrayAsync(ct);

    public Task<GraphUserProfile?> FindUserByEmailAsync(ClaimsPrincipal principal, string email, CancellationToken ct = default) =>
        Users.Where(u => u.Email == email).Select(Profile).FirstOrDefaultAsync(ct);

    public Task<GraphUserProfile?> GetUserProfileAsync(ClaimsPrincipal principal, string userObjectId, CancellationToken ct = default) =>
        Guid.TryParse(userObjectId, out var id)
            ? Users.Where(u => u.Id == id).Select(Profile).SingleOrDefaultAsync(ct)
            : Task.FromResult<GraphUserProfile?>(null);

    public async Task<EntraUserAttributes?> GetAttributesAsync(string userId, ClaimsPrincipal principal, CancellationToken ct = default) =>
        await GetUserProfileAsync(principal, userId, ct) is { } profile ? new(profile.IamId) : null;

    public Task<IamIdentity?> GetByIamId(string iamId) =>
        Users.Where(u => u.IamId == iamId).Select(u => new IamIdentity(u.IamId, u.EmployeeId, u.DisplayName ?? u.Kerberos)).SingleOrDefaultAsync();

    public Task<string?> GetKerberosByIamId(string iamId) =>
        Users.Where(u => u.IamId == iamId).Select(u => u.Kerberos).SingleOrDefaultAsync();
}
