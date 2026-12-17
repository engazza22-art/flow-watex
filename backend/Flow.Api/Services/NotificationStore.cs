using Flow.Api.Data;
using Flow.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Flow.Api.Services;

/// <summary>
/// Persists and serves employee notifications for assigned tasks and missions.
/// </summary>
public sealed class NotificationStore(IDbContextFactory<FlowDbContext> dbFactory)
{
    private const int MaxReturnedNotifications = 50;

    public async Task<NotificationFeedResponse> GetForUserAsync(Guid userId)
    {
        await using FlowDbContext db = await dbFactory.CreateDbContextAsync();

        List<NotificationDto> items = await db.Notifications
            .AsNoTracking()
            .Where(n => n.UserId == userId)
            .OrderByDescending(n => n.CreatedAtUtc)
            .Take(MaxReturnedNotifications)
            .Select(n => ToDto(n))
            .ToListAsync();

        int unreadCount = await db.Notifications
            .AsNoTracking()
            .CountAsync(n => n.UserId == userId && !n.IsRead);

        return new NotificationFeedResponse(items, unreadCount);
    }

    public async Task<NotificationDto?> MarkAsReadAsync(Guid userId, Guid notificationId)
    {
        await using FlowDbContext db = await dbFactory.CreateDbContextAsync();
        NotificationRecord? record = await db.Notifications
            .FirstOrDefaultAsync(n => n.Id == notificationId && n.UserId == userId);

        if (record is null)
        {
            return null;
        }

        if (!record.IsRead)
        {
            record.IsRead = true;
            record.ReadAtUtc = DateTime.UtcNow;
            await db.SaveChangesAsync();
        }

        return ToDto(record);
    }

    public async Task<int> MarkAllAsReadAsync(Guid userId)
    {
        await using FlowDbContext db = await dbFactory.CreateDbContextAsync();
        List<NotificationRecord> unread = await db.Notifications
            .Where(n => n.UserId == userId && !n.IsRead)
            .ToListAsync();

        if (unread.Count == 0)
        {
            return 0;
        }

        DateTime now = DateTime.UtcNow;
        foreach (NotificationRecord item in unread)
        {
            item.IsRead = true;
            item.ReadAtUtc = now;
        }

        await db.SaveChangesAsync();
        return unread.Count;
    }

    private static NotificationDto ToDto(NotificationRecord record) =>
        new(
            record.Id,
            record.Type,
            record.Title,
            record.Message,
            record.EntityType,
            record.EntityId,
            record.RelatedProjectId,
            record.ItemTitle,
            record.ContextName,
            record.CreatedByName,
            record.IsRead,
            record.ReadAtUtc,
            record.CreatedAtUtc);
}
