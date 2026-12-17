using System.Security.Claims;
using Flow.Api.Models;
using Flow.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Flow.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public sealed class NotificationsController(NotificationStore notificationStore) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetMine()
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
        {
            return Unauthorized();
        }

        NotificationFeedResponse feed = await notificationStore.GetForUserAsync(userId);
        return Ok(feed);
    }

    [HttpPatch("{id:guid}/read")]
    public async Task<IActionResult> MarkAsRead(Guid id)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
        {
            return Unauthorized();
        }

        NotificationDto? updated = await notificationStore.MarkAsReadAsync(userId, id);
        if (updated is null)
        {
            return NotFound(new { code = "NOTIFICATION_NOT_FOUND", message = "Notification not found." });
        }

        return Ok(updated);
    }

    [HttpPatch("read-all")]
    public async Task<IActionResult> MarkAllAsRead()
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
        {
            return Unauthorized();
        }

        int updatedCount = await notificationStore.MarkAllAsReadAsync(userId);
        return Ok(new { updatedCount });
    }
}
