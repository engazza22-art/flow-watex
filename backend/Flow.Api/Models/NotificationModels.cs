namespace Flow.Api.Models;

public static class NotificationTypes
{
    public const string TaskAssigned = "TaskAssigned";
    public const string MissionAssigned = "MissionAssigned";
}

public sealed record NotificationDto(
    Guid Id,
    string Type,
    string Title,
    string Message,
    string EntityType,
    Guid EntityId,
    Guid? RelatedProjectId,
    string ItemTitle,
    string ContextName,
    string CreatedByName,
    bool IsRead,
    DateTime? ReadAtUtc,
    DateTime CreatedAtUtc);

public sealed record NotificationFeedResponse(
    IReadOnlyList<NotificationDto> Items,
    int UnreadCount);
