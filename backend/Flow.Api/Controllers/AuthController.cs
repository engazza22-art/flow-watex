using System.Security.Claims;
using Flow.Api.Models;
using Flow.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Flow.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class AuthController(
    UserStore userStore,
    PasswordHasher passwordHasher,
    JwtTokenService jwtTokenService
) : ControllerBase
{
    [HttpPost("login")]
    [AllowAnonymous]
    public async Task<IActionResult> Login([FromBody] LoginRequest request)
    {
        if (!string.IsNullOrWhiteSpace(request.Portal) && !UserRoles.IsValid(request.Portal))
        {
            return BadRequest(new
            {
                code = "INVALID_PORTAL",
                message = "Portal must be Employee or Management."
            });
        }

        string? ipAddress = HttpContext.Connection.RemoteIpAddress?.ToString();

        UserAccount? user = await userStore.FindByUsernameAsync(request.Username);
        if (user is null || !passwordHasher.Verify(request.Password, user.PasswordHash))
        {
            await userStore.RecordFailedLoginAsync(request.Username, ipAddress);
            return Unauthorized(new
            {
                code = "INVALID_CREDENTIALS",
                message = "Invalid username or password."
            });
        }

        if (!user.IsActive)
        {
            await userStore.RecordBlockedLoginAsync(
                user.Username,
                "Account is deactivated.",
                ipAddress);

            return StatusCode(StatusCodes.Status403Forbidden, new
            {
                code = "ACCOUNT_DISABLED",
                message = "This account is currently deactivated. Please contact management."
            });
        }

        if (!string.IsNullOrWhiteSpace(request.Portal))
        {
            string requestedPortal = UserRoles.Normalize(request.Portal);
            if (!string.Equals(user.Role, requestedPortal, StringComparison.Ordinal))
            {
                await userStore.RecordBlockedLoginAsync(
                    user.Username,
                    $"Portal mismatch: requested {requestedPortal}, account is {user.Role}.",
                    ipAddress);

                return StatusCode(StatusCodes.Status403Forbidden, new
                {
                    code = "PORTAL_MISMATCH",
                    accountRole = user.Role,
                    message = $"This account belongs to the {user.Role} portal."
                });
            }
        }

        await userStore.RecordLoginAsync(user.Id, ipAddress);
        (string token, DateTime expiresAtUtc) = jwtTokenService.IssueToken(user);

        return Ok(new LoginResponse(
            Token: token,
            ExpiresAtUtc: expiresAtUtc,
            User: UserProfileDto.FromAccount(user)
        ));
    }

    [HttpGet("me")]
    [Authorize]
    public async Task<IActionResult> Me()
    {
        string? subject = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(subject, out Guid userId))
        {
            return Unauthorized();
        }

        UserAccount? user = await userStore.FindByIdAsync(userId);
        if (user is null || !user.IsActive)
        {
            return Unauthorized();
        }

        return Ok(UserProfileDto.FromAccount(user));
    }
}
