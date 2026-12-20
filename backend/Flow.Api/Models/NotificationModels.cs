namespace Flow.Api.Models;

public static class NotificationTypes
{
    public const string TaskAssigned = "TaskAssigned";
    public const string TaskComment = "TaskComment";
    public const string TaskCompleted = "TaskCompleted";
    public const string ReportApproved = "ReportApproved";
    public const string DailyReportReminder = "DailyReportReminder";
    public const string MissionAssigned = "MissionAssigned";
    public const string ProjectApprovalPending = "ProjectApprovalPending";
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
