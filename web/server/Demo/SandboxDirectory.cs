using System.Security.Claims;
using server.core.Services;
using Server.Services;

namespace Server.Demo;

internal sealed class SandboxDirectory : IGraphService, IIdentityService, IEntraUserAttributeService
{
    public Task<GraphUserPhoto?> GetMePhotoAsync(ClaimsPrincipal principal, CancellationToken ct = default) =>
        Task.FromResult<GraphUserPhoto?>(null);

    public Task<IReadOnlyList<GraphUserSearchResult>> SearchUsersAsync(ClaimsPrincipal principal, string query, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<GraphUserSearchResult>>([]);

    public Task<IReadOnlyList<GraphUserProfile>> FindEligibleUsersByIamIdAsync(ClaimsPrincipal principal, string iamId, Guid? linkedObjectId = null, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<GraphUserProfile>>([]);

    public Task<GraphUserProfile?> FindUserByEmailAsync(ClaimsPrincipal principal, string email, CancellationToken ct = default) =>
        Task.FromResult<GraphUserProfile?>(null);

    public Task<GraphUserProfile?> GetUserProfileAsync(ClaimsPrincipal principal, string userObjectId, CancellationToken ct = default) =>
        Task.FromResult<GraphUserProfile?>(null);

    public Task<EntraUserAttributes?> GetAttributesAsync(string userId, ClaimsPrincipal principal, CancellationToken ct = default) =>
        Task.FromResult<EntraUserAttributes?>(null);

    public Task<IamIdentity?> GetByIamId(string iamId) =>
        Task.FromResult<IamIdentity?>(null);

    public Task<string?> GetKerberosByIamId(string iamId) =>
        Task.FromResult<string?>(null);
}
