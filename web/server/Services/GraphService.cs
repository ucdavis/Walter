using Azure.Core;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.Graph;
using Microsoft.Graph.Models;
using Microsoft.Identity.Client;
using Microsoft.Identity.Web;
using Microsoft.Kiota.Abstractions;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;

namespace Server.Services;

public interface IGraphService
{
    Task<GraphUserPhoto?> GetMePhotoAsync(ClaimsPrincipal principal, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<GraphUserSearchResult>> SearchUsersAsync(
        ClaimsPrincipal principal,
        string query,
        CancellationToken cancellationToken = default);

    /// <summary>Validates the linked account or finds up to two eligible accounts with this exact campus IAM ID; two means the identity is ambiguous.</summary>
    Task<IReadOnlyList<GraphUserProfile>> FindEligibleUsersByIamIdAsync(
        ClaimsPrincipal principal,
        string iamId,
        Guid? linkedObjectId = null,
        CancellationToken cancellationToken = default);

    Task<GraphUserProfile?> FindUserByEmailAsync(
        ClaimsPrincipal principal,
        string email,
        CancellationToken cancellationToken = default);

    Task<GraphUserProfile?> GetUserProfileAsync(
        ClaimsPrincipal principal,
        string userObjectId,
        CancellationToken cancellationToken = default);
}

public sealed record GraphUserPhoto(byte[] Bytes, string ContentType);

public sealed record GraphUserSearchResult(string Id, string? DisplayName, string? Email);

public sealed record GraphUserProfile(
    string Id,
    string? DisplayName,
    string? Email,
    string? IamId);

public sealed class GraphService : IGraphService
{
    private static readonly string[] RequiredScopes = new[] { "User.Read.All" };
    private const string ExcludedEmailSuffix = "@ad3.ucdavis.edu";
    private const int MaxPeopleSearchResults = 5;
    private const int GraphPeopleCandidateLimit = 25;

    private readonly ITokenAcquisition _tokenAcquisition;
    private readonly ILogger<GraphService> _logger;

    public GraphService(ITokenAcquisition tokenAcquisition, ILogger<GraphService> logger)
    {
        _tokenAcquisition = tokenAcquisition;
        _logger = logger;
    }

    public async Task<GraphUserPhoto?> GetMePhotoAsync(ClaimsPrincipal principal, CancellationToken cancellationToken = default)
    {
        var graphClient = CreateGraphClient(principal);

        try
        {
            var stream = await graphClient.Me.Photo.Content.GetAsync(cancellationToken: cancellationToken);
            if (stream is null)
            {
                return null;
            }

            await using (stream)
            {
                using var ms = new MemoryStream();
                await stream.CopyToAsync(ms, cancellationToken);
                var bytes = ms.ToArray();
                if (bytes.Length == 0)
                {
                    return null;
                }

                var contentType = GuessImageContentType(bytes) ?? "image/jpeg";
                return new GraphUserPhoto(bytes, contentType);
            }
        }
        catch (ApiException ex) when (ex.ResponseStatusCode == 404)
        {
            return null;
        }
        catch (MicrosoftIdentityWebChallengeUserException ex)
        {
            _logger.LogInformation(ex, "User interaction required to acquire Graph token for profile photo.");
            return null;
        }
        catch (MsalUiRequiredException ex)
        {
            _logger.LogInformation(ex, "User interaction required to acquire Graph token for profile photo.");
            return null;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to retrieve current user's profile photo from Microsoft Graph.");
            throw;
        }
    }

    public async Task<IReadOnlyList<GraphUserSearchResult>> SearchUsersAsync(
        ClaimsPrincipal principal,
        string query,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(query))
        {
            return Array.Empty<GraphUserSearchResult>();
        }

        var normalizedQuery = query.Trim();
        if (normalizedQuery.Length < 3)
        {
            return Array.Empty<GraphUserSearchResult>();
        }

        var graphClient = CreateGraphClient(principal);
        var escaped = normalizedQuery.Replace("'", "''");
        var prefixFilter =
            "(" +
            $"startswith(displayName,'{escaped}') or " +
            $"startswith(givenName,'{escaped}') or " +
            $"startswith(surname,'{escaped}') or " +
            $"startswith(mail,'{escaped}') or " +
            $"startswith(userPrincipalName,'{escaped}')" +
            ")";

        async Task<IReadOnlyList<GraphUserSearchResult>> SearchByPrefixAsync()
        {
            var filterResult = await graphClient.Users.GetAsync(requestConfiguration =>
            {
                requestConfiguration.Headers.Add("ConsistencyLevel", "eventual");
                requestConfiguration.QueryParameters.Top = GraphPeopleCandidateLimit;
                requestConfiguration.QueryParameters.Count = true;
                requestConfiguration.QueryParameters.Select = new[]
                {
                    "id",
                    "displayName",
                    "mail",
                    "userPrincipalName",
                    "accountEnabled",
                    "userType",
                };
                requestConfiguration.QueryParameters.Filter = prefixFilter;
            }, cancellationToken);

            return BuildValidSearchResults(filterResult?.Value);
        }

        try
        {
            // Prefer $search to behave more like Entra's directory picker (matches on name/email tokens).
            var sanitized = normalizedQuery.Replace("\"", string.Empty);

            var searchResult = await graphClient.Users.GetAsync(requestConfiguration =>
            {
                requestConfiguration.Headers.Add("ConsistencyLevel", "eventual");

                requestConfiguration.QueryParameters.Top = GraphPeopleCandidateLimit;
                requestConfiguration.QueryParameters.Count = true;
                requestConfiguration.QueryParameters.Select = new[]
                {
                    "id",
                    "displayName",
                    "mail",
                    "userPrincipalName",
                    "accountEnabled",
                    "userType",
                };
                requestConfiguration.QueryParameters.Search = $"\"{sanitized}\"";
            }, cancellationToken);

            var searchResults = BuildValidSearchResults(searchResult?.Value);
            if (searchResults.Count > 0)
            {
                return searchResults;
            }

            // Some tenants under-return with $search for certain surnames/aliases; fall back to startswith.
            return await SearchByPrefixAsync();
        }
        catch (ApiException ex) when (ex.ResponseStatusCode == 400)
        {
            // Fallback to a prefix-filter search in case $search is unavailable in a given tenant/config.
            return await SearchByPrefixAsync();
        }
    }

    private static readonly string[] GrantAccountFields =
        ["id", "displayName", "mail", "userPrincipalName", "accountEnabled", "userType", "onPremisesExtensionAttributes"];

    /// <summary>Legacy campus accounts may have no user type. Every grant still requires an enabled account with the exact IAM ID.</summary>
    private static GraphUserProfile? EligibleGrantProfile(User? user, string iamId)
    {
        if (user?.AccountEnabled != true || !Guid.TryParse(user.Id, out var id) || id == Guid.Empty ||
            (!string.IsNullOrWhiteSpace(user.UserType) && !string.Equals(user.UserType, "Member", StringComparison.OrdinalIgnoreCase)) ||
            !string.Equals(user.OnPremisesExtensionAttributes?.ExtensionAttribute7?.Trim(), iamId, StringComparison.Ordinal))
        {
            return null;
        }

        return new GraphUserProfile(user.Id!, user.DisplayName, user.Mail ?? user.UserPrincipalName, iamId);
    }

    /// <summary>Resolves a selected Person to eligible Entra accounts without relying on email aliases.</summary>
    public Task<IReadOnlyList<GraphUserProfile>> FindEligibleUsersByIamIdAsync(
        ClaimsPrincipal principal,
        string iamId,
        Guid? linkedObjectId = null,
        CancellationToken cancellationToken = default)
    {
        return FindEligibleUsersByIamIdAsync(CreateGraphClient(principal), iamId, linkedObjectId, cancellationToken);
    }

    /// <summary>Checks all result pages until uniqueness is established or a second eligible account makes the match ambiguous.</summary>
    internal static async Task<IReadOnlyList<GraphUserProfile>> FindEligibleUsersByIamIdAsync(
        GraphServiceClient graphClient,
        string iamId,
        Guid? linkedObjectId = null,
        CancellationToken cancellationToken = default)
    {
        var normalizedIamId = iamId.Trim();
        if (normalizedIamId.Length == 0)
        {
            return Array.Empty<GraphUserProfile>();
        }

        // An existing grant link pins the lookup to one object, even when other accounts share its IAM ID.
        if (linkedObjectId is Guid linkedId)
        {
            try
            {
                var user = await graphClient.Users[linkedId.ToString()].GetAsync(
                    config => config.QueryParameters.Select = GrantAccountFields, cancellationToken);
                var profile = EligibleGrantProfile(user, normalizedIamId);
                return profile is not null && Guid.Parse(profile.Id) == linkedId ? [profile] : [];
            }
            catch (ApiException ex) when (ex.ResponseStatusCode == 404)
            {
                return [];
            }
        }

        var escaped = normalizedIamId.Replace("'", "''");
        var page = await graphClient.Users.GetAsync(config =>
        {
            config.Headers.Add("ConsistencyLevel", "eventual");
            config.QueryParameters.Count = true;
            config.QueryParameters.Top = 25;
            config.QueryParameters.Filter = $"onPremisesExtensionAttributes/extensionAttribute7 eq '{escaped}'";
            config.QueryParameters.Select = GrantAccountFields;
        }, cancellationToken);

        var matches = new Dictionary<string, GraphUserProfile>(StringComparer.OrdinalIgnoreCase);
        while (page is not null)
        {
            foreach (var user in page.Value ?? [])
            {
                var profile = EligibleGrantProfile(user, normalizedIamId);
                if (profile is null) continue;

                matches.TryAdd(profile.Id, profile);
                if (matches.Count == 2)
                {
                    return matches.Values.ToArray();
                }
            }

            // A later page may contain a second eligible account; never grant based on the first match alone.
            if (string.IsNullOrWhiteSpace(page.OdataNextLink))
            {
                break;
            }

            page = await graphClient.Users.WithUrl(page.OdataNextLink).GetAsync(
                config => config.Headers.Add("ConsistencyLevel", "eventual"), cancellationToken);
        }

        return matches.Values.ToArray();
    }

    public async Task<GraphUserProfile?> FindUserByEmailAsync(
        ClaimsPrincipal principal,
        string email,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(email))
        {
            return null;
        }

        var graphClient = CreateGraphClient(principal);

        // Try the provided address first, then known UC Davis domain aliases for exact-match resolution.
        foreach (var candidateEmail in EnumerateEmailCandidates(email))
        {
            var user = await TryFindUserByExactEmailAsync(graphClient, candidateEmail, cancellationToken);
            user ??= await TryFindUserBySearchAsync(principal, candidateEmail, cancellationToken);
            if (user?.Id is null)
            {
                continue;
            }

            var profile = await TryGetUserProfileByIdAsync(graphClient, user.Id, cancellationToken);
            if (profile is not null)
            {
                return profile;
            }
        }

        return null;
    }

    internal static IReadOnlyList<GraphUserSearchResult> BuildValidSearchResults(
        IList<User>? users)
    {
        if (users is null || users.Count == 0)
        {
            return Array.Empty<GraphUserSearchResult>();
        }

        return users
            .Where(u => !string.IsNullOrWhiteSpace(u.Id))
            .Where(u => u.AccountEnabled != false)
            .Where(u => !string.Equals(u.UserType, "Guest", StringComparison.OrdinalIgnoreCase))
            .Where(u => !HasExcludedEmailSuffix(u.Mail))
            .Where(u => !HasExcludedEmailSuffix(u.UserPrincipalName))
            .Select(u => new GraphUserSearchResult(
                Id: u.Id!,
                DisplayName: u.DisplayName?.Trim(),
                Email: u.Mail ?? u.UserPrincipalName))
            .GroupBy(x => x.Id, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .OrderBy(u => u.DisplayName ?? string.Empty, StringComparer.OrdinalIgnoreCase)
            .ThenBy(u => u.Email ?? string.Empty, StringComparer.OrdinalIgnoreCase)
            .Take(MaxPeopleSearchResults)
            .ToArray();
    }

    internal static IReadOnlyList<string> EnumerateEmailCandidates(string email)
    {
        if (string.IsNullOrWhiteSpace(email))
        {
            return Array.Empty<string>();
        }

        var normalized = email.Trim().ToLowerInvariant();
        var candidates = new List<string> { normalized };

        var atIndex = normalized.IndexOf('@');
        if (atIndex <= 0 || atIndex == normalized.Length - 1)
        {
            return candidates;
        }

        var localPart = normalized[..atIndex];
        var domain = normalized[(atIndex + 1)..];

        // Health and other UC Davis subdomains often map back to a primary @ucdavis.edu Entra identity.
        if (domain.EndsWith(".ucdavis.edu", StringComparison.OrdinalIgnoreCase) &&
            !string.Equals(domain, "ucdavis.edu", StringComparison.OrdinalIgnoreCase))
        {
            candidates.Add($"{localPart}@ucdavis.edu");
        }

        return candidates
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    internal static IReadOnlyList<string> EnumerateSearchTerms(string email)
    {
        if (string.IsNullOrWhiteSpace(email))
        {
            return Array.Empty<string>();
        }

        var normalized = email.Trim().ToLowerInvariant();
        var terms = new List<string> { normalized };

        var atIndex = normalized.IndexOf('@');
        if (atIndex > 0)
        {
            var localPart = normalized[..atIndex];
            if (localPart.Length >= 3)
            {
                terms.Add(localPart);
            }
        }

        return terms
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    private async Task<User?> TryFindUserBySearchAsync(
        ClaimsPrincipal principal,
        string email,
        CancellationToken cancellationToken = default)
    {
        foreach (var query in EnumerateSearchTerms(email))
        {
            var results = await SearchUsersAsync(principal, query, cancellationToken);
            var matchingResult = results.FirstOrDefault(r =>
                    string.Equals(r.Email?.Trim(), email, StringComparison.OrdinalIgnoreCase))
                ?? results.FirstOrDefault(r => HasMatchingEmailLocalPart(r.Email, email));

            if (matchingResult?.Id is null)
            {
                continue;
            }

            return new User
            {
                Id = matchingResult.Id,
                Mail = matchingResult.Email,
                UserPrincipalName = matchingResult.Email,
                AccountEnabled = true,
                UserType = "Member",
            };
        }

        return null;
    }

    private static async Task<User?> TryFindUserByExactEmailAsync(
        GraphServiceClient graphClient,
        string email,
        CancellationToken cancellationToken = default)
    {
        var escaped = email.Replace("'", "''");
        var users = await graphClient.Users.GetAsync(requestConfiguration =>
        {
            requestConfiguration.Headers.Add("ConsistencyLevel", "eventual");
            requestConfiguration.QueryParameters.Top = 5;
            requestConfiguration.QueryParameters.Count = true;
            requestConfiguration.QueryParameters.Select = new[]
            {
                "id",
                "displayName",
                "mail",
                "userPrincipalName",
                "accountEnabled",
                "userType",
            };
            requestConfiguration.QueryParameters.Filter =
                $"mail eq '{escaped}' or userPrincipalName eq '{escaped}'";
        }, cancellationToken);

        return users?.Value?
            .Where(IsEligibleDirectoryUser)
            .FirstOrDefault(u =>
                string.Equals(u.Mail?.Trim(), email, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(u.UserPrincipalName?.Trim(), email, StringComparison.OrdinalIgnoreCase));
    }

    private static bool HasExcludedEmailSuffix(string? email)
    {
        if (string.IsNullOrWhiteSpace(email))
        {
            return false;
        }

        return email.EndsWith(ExcludedEmailSuffix, StringComparison.OrdinalIgnoreCase);
    }

    private static bool HasMatchingEmailLocalPart(string? resultEmail, string candidateEmail)
    {
        var resultLocalPart = ExtractEmailLocalPart(resultEmail);
        var candidateLocalPart = ExtractEmailLocalPart(candidateEmail);

        return !string.IsNullOrWhiteSpace(resultLocalPart) &&
               !string.IsNullOrWhiteSpace(candidateLocalPart) &&
               string.Equals(resultLocalPart, candidateLocalPart, StringComparison.OrdinalIgnoreCase);
    }

    private static string? ExtractEmailLocalPart(string? email)
    {
        if (string.IsNullOrWhiteSpace(email))
        {
            return null;
        }

        var normalized = email.Trim();
        var atIndex = normalized.IndexOf('@');
        if (atIndex <= 0)
        {
            return null;
        }

        return normalized[..atIndex];
    }

    private static bool IsEligibleDirectoryUser(User user)
    {
        return !string.IsNullOrWhiteSpace(user.Id) &&
               user.AccountEnabled != false &&
               !string.Equals(user.UserType, "Guest", StringComparison.OrdinalIgnoreCase) &&
               !HasExcludedEmailSuffix(user.Mail) &&
               !HasExcludedEmailSuffix(user.UserPrincipalName);
    }

    public async Task<GraphUserProfile?> GetUserProfileAsync(
        ClaimsPrincipal principal,
        string userObjectId,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(userObjectId))
        {
            return null;
        }

        var graphClient = CreateGraphClient(principal);
        return await TryGetUserProfileByIdAsync(graphClient, userObjectId, cancellationToken);
    }

    private static async Task<GraphUserProfile?> TryGetUserProfileByIdAsync(
        GraphServiceClient graphClient,
        string userObjectId,
        CancellationToken cancellationToken = default)
    {
        try
        {
            var user = await graphClient.Users[userObjectId]
                .GetAsync(requestConfiguration =>
                {
                    requestConfiguration.QueryParameters.Select = new[]
                    {
                        "id",
                        "displayName",
                        "mail",
                        "userPrincipalName",
                        "onPremisesExtensionAttributes",
                    };
                }, cancellationToken);

            if (user?.Id is null)
            {
                return null;
            }

            var extensions = user.OnPremisesExtensionAttributes;
            return new GraphUserProfile(
                Id: user.Id,
                DisplayName: user.DisplayName,
                Email: user.Mail ?? user.UserPrincipalName,
                IamId: extensions?.ExtensionAttribute7);
        }
        catch (ApiException ex) when (ex.ResponseStatusCode == 404)
        {
            return null;
        }
    }

    private GraphServiceClient CreateGraphClient(ClaimsPrincipal principal)
    {
        var credential = new TokenAcquisitionTokenCredential(_tokenAcquisition, _logger, principal);
        return new GraphServiceClient(credential, RequiredScopes);
    }

    private static string? GuessImageContentType(ReadOnlySpan<byte> bytes)
    {
        // JPEG: FF D8 FF
        if (bytes.Length >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF)
        {
            return "image/jpeg";
        }

        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if (bytes.Length >= 8 &&
            bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47 &&
            bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A)
        {
            return "image/png";
        }

        // GIF: GIF87a / GIF89a
        if (bytes.Length >= 6 &&
            bytes[0] == 0x47 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x38 &&
            (bytes[4] == 0x37 || bytes[4] == 0x39) && bytes[5] == 0x61)
        {
            return "image/gif";
        }

        // BMP: 42 4D
        if (bytes.Length >= 2 && bytes[0] == 0x42 && bytes[1] == 0x4D)
        {
            return "image/bmp";
        }

        // WebP: RIFF....WEBP
        if (bytes.Length >= 12 &&
            bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46 &&
            bytes[8] == 0x57 && bytes[9] == 0x45 && bytes[10] == 0x42 && bytes[11] == 0x50)
        {
            return "image/webp";
        }

        return null;
    }

    private sealed class TokenAcquisitionTokenCredential : TokenCredential
    {
        private readonly ITokenAcquisition _tokenAcquisition;
        private readonly ILogger _logger;
        private readonly ClaimsPrincipal _principal;

        public TokenAcquisitionTokenCredential(ITokenAcquisition tokenAcquisition, ILogger logger, ClaimsPrincipal principal)
        {
            _tokenAcquisition = tokenAcquisition;
            _logger = logger;
            _principal = principal;
        }

        public override AccessToken GetToken(TokenRequestContext requestContext, CancellationToken cancellationToken)
        {
            return GetTokenAsync(requestContext, cancellationToken).GetAwaiter().GetResult();
        }

        public override async ValueTask<AccessToken> GetTokenAsync(TokenRequestContext requestContext, CancellationToken cancellationToken)
        {
            var scopes = requestContext.Scopes is { Length: > 0 } ? requestContext.Scopes : RequiredScopes;
            try
            {
                var options = new TokenAcquisitionOptions { CancellationToken = cancellationToken };
                var accessToken = await _tokenAcquisition.GetAccessTokenForUserAsync(
                    scopes,
                    authenticationScheme: OpenIdConnectDefaults.AuthenticationScheme,
                    user: _principal,
                    tokenAcquisitionOptions: options);

                var expiresOn = TryGetExpiry(accessToken);
                return new AccessToken(accessToken, expiresOn);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to acquire Graph access token");
                throw;
            }
        }

        private static DateTimeOffset TryGetExpiry(string token)
        {
            try
            {
                var handler = new JwtSecurityTokenHandler();
                var securityToken = handler.ReadJwtToken(token);
                return securityToken.ValidTo;
            }
            catch
            {
                return DateTimeOffset.UtcNow.AddMinutes(5);
            }
        }
    }
}
