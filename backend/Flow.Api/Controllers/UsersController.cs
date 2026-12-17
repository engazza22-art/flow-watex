using System.Security.Claims;
using Flow.Api.Models;
using Flow.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Flow.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Roles = UserRoles.Management)]
public sealed class UsersController(UserStore userStore) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetAll()
    {
        IReadOnlyList<UserAccount> users = await userStore.GetAllAsync();
        return Ok(users.Select(UserProfileDto.FromAccount));
    }

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateUserRequest request)
    {
        if (!UserRoles.IsValid(request.Role))
        {
            return BadRequest(new
            {
                code = "INVALID_ROLE",
                message = "Role must be Employee or Management."
            });
        }

        if (!JobTitles.IsValid(request.JobTitle))
        {
            return BadRequest(new
            {
                code = "INVALID_JOB_TITLE",
                message = "Job title must be Engineer, Technician, Worker, or Assistant."
            });
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        (bool created, UserAccount? user, string? error) =
            await userStore.CreateAsync(request, actorId, actorUsername);
        if (!created || user is null)
        {
            return Conflict(new
            {
                code = "USERNAME_EXISTS",
                message = error ?? "Could not create user."
            });
        }

        UserProfileDto profile = UserProfileDto.FromAccount(user);
        return CreatedAtAction(nameof(GetAll), new { id = profile.Id }, profile);
    }

    [HttpPatch("{id:guid}/status")]
    public async Task<IActionResult> UpdateStatus(Guid id, [FromBody] UpdateUserStatusRequest request)
    {
        string? currentUserId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (Guid.TryParse(currentUserId, out Guid callerId) && callerId == id && !request.IsActive)
        {
            return BadRequest(new
            {
                code = "CANNOT_DISABLE_SELF",
                message = "You cannot deactivate your own account."
            });
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        UserAccount? updated = await userStore.SetActiveStatusAsync(id, request.IsActive, actorId, actorUsername);
        if (updated is null)
        {
            return NotFound(new { code = "USER_NOT_FOUND", message = "User not found." });
        }

        return Ok(UserProfileDto.FromAccount(updated));
    }

    [HttpPost("{id:guid}/reset-password")]
    public async Task<IActionResult> ResetPassword(Guid id, [FromBody] ResetPasswordRequest request)
    {
        (Guid? actorId, string actorUsername) = CurrentActor();
        bool ok = await userStore.ResetPasswordAsync(id, request.NewPassword, actorId, actorUsername);
        if (!ok)
        {
            return NotFound(new { code = "USER_NOT_FOUND", message = "User not found." });
        }

        return Ok(new { message = "Password updated successfully." });
    }

    private (Guid? ActorId, string ActorName) CurrentActor()
    {
        Guid? actorId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid parsed)
            ? parsed
            : null;

        string username =
            User.FindFirstValue(ClaimTypes.Name) ??
            User.FindFirstValue("full_name") ??
            string.Empty;

        return (actorId, username);
    }
}
