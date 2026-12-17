using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace Flow.Api.Services;

/// <summary>
/// ASP.NET Core authentication handler validating Bearer JWTs issued by <see cref="JwtTokenService"/>.
/// </summary>
public sealed class BearerAuthHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder,
    JwtTokenService jwtService,
    UserStore userStore
) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "Bearer";

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        string? authHeader = Request.Headers.Authorization.FirstOrDefault();
        if (string.IsNullOrWhiteSpace(authHeader) ||
            !authHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            return AuthenticateResult.NoResult();
        }

        string token = authHeader["Bearer ".Length..].Trim();
        ClaimsPrincipal? principal = jwtService.ValidateToken(token);
        if (principal is null)
        {
            return AuthenticateResult.Fail("Invalid or expired token.");
        }

        string? userIdClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userIdClaim, out Guid userId))
        {
            return AuthenticateResult.Fail("Malformed token subject.");
        }

        var user = await userStore.FindByIdAsync(userId);
        if (user is null || !user.IsActive)
        {
            return AuthenticateResult.Fail("Account is inactive or no longer exists.");
        }

        var ticket = new AuthenticationTicket(principal, Scheme.Name);
        return AuthenticateResult.Success(ticket);
    }
}
