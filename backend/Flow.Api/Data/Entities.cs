namespace Flow.Api.Data;

/// <summary>
/// Relational representation of a project.
/// </summary>
public sealed class ProjectRecord
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Location { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string Department { get; set; } = string.Empty;
    public DateTime? StartDate { get; set; }
    public DateTime? DeliveryDate { get; set; }
    public Guid CreatedById { get; set; }
    public string CreatedByName { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public bool IsApproved { get; set; } = true;
    public Guid? ApprovedById { get; set; }
    public string ApprovedByName { get; set; } = string.Empty;
    public DateTime? ApprovedAtUtc { get; set; }

    public List<ProjectEmployeeRecord> Employees { get; set; } = [];
    public List<ProjectTaskRecord> Tasks { get; set; } = [];
    public List<ProjectFileRecord> Files { get; set; } = [];
}

/// <summary>
/// Metadata for a project file stored under App_Data/projects.
/// </summary>
public sealed class ProjectFileRecord
{
    public Guid Id { get; set; }
    public Guid ProjectId { get; set; }
    public string FileName { get; set; } = string.Empty;
    public string StoredFileName { get; set; } = string.Empty;
    public string ContentType { get; set; } = "application/octet-stream";
    public long SizeBytes { get; set; }
    public DateTime UploadedAtUtc { get; set; } = DateTime.UtcNow;

    public ProjectRecord? Project { get; set; }
}

/// <summary>
/// Join table assigning a user (employee) to a project. Names are snapshotted
/// so historical rows stay readable if the account is renamed later.
/// </summary>
public sealed class ProjectEmployeeRecord
{
    public Guid ProjectId { get; set; }
    public Guid UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Department { get; set; } = string.Empty;
    public DateTime AddedAtUtc { get; set; } = DateTime.UtcNow;

    public ProjectRecord? Project { get; set; }
}

/// <summary>
/// A task assigned to one or more employees inside a project.
/// </summary>
public sealed class ProjectTaskRecord
{
    public Guid Id { get; set; }
    public Guid ProjectId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    // Legacy single-assignee fields (kept for backward compatibility / migration).
    public Guid EmployeeId { get; set; }
    public string EmployeeName { get; set; } = string.Empty;
    public DateTime? StartDate { get; set; }
    public DateTime? DeliveryDate { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;

    public ProjectRecord? Project { get; set; }
    public List<ProjectTaskEmployeeRecord> Assignees { get; set; } = [];
    public List<TaskDailyReportRecord> DailyReports { get; set; } = [];
    public List<TaskCommentRecord> Comments { get; set; } = [];
}

/// <summary>
/// Comment or priority directive added by management on a project task.
/// </summary>
public sealed class TaskCommentRecord
{
    public Guid Id { get; set; }
    public Guid TaskId { get; set; }
    public Guid AuthorId { get; set; }
    public string AuthorName { get; set; } = string.Empty;
    public string Priority { get; set; } = "Normal";
    public string Content { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;

    public ProjectTaskRecord? Task { get; set; }
}

/// <summary>
/// Daily progress report submitted by an assignee for a project task.
/// </summary>
public sealed class TaskDailyReportRecord
{
    public Guid Id { get; set; }
    public Guid TaskId { get; set; }
    public Guid UserId { get; set; }
    public string UserName { get; set; } = string.Empty;
    public DateTime ReportDate { get; set; }
    public int CompletionPercent { get; set; }
    public string Summary { get; set; } = string.Empty;
    public bool IsApproved { get; set; }
    public Guid? ApprovedById { get; set; }
    public string ApprovedByName { get; set; } = string.Empty;
    public DateTime? ApprovedAtUtc { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;

    public ProjectTaskRecord? Task { get; set; }
}

/// <summary>
/// Join table assigning a project employee to a task.
/// </summary>
public sealed class ProjectTaskEmployeeRecord
{
    public Guid TaskId { get; set; }
    public Guid UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Department { get; set; } = string.Empty;
    public DateTime AddedAtUtc { get; set; } = DateTime.UtcNow;

    public ProjectTaskRecord? Task { get; set; }
}

/// <summary>
/// Append-only activity trail recording every meaningful change in the system.
/// </summary>
public sealed class AuditLogRecord
{
    public long Id { get; set; }
    public DateTime OccurredAtUtc { get; set; } = DateTime.UtcNow;
    public Guid? UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string Action { get; set; } = string.Empty;
    public string EntityType { get; set; } = string.Empty;
    public string EntityId { get; set; } = string.Empty;
    public string Details { get; set; } = string.Empty;
    public string? IpAddress { get; set; }
}

/// <summary>
/// Field mission / site visit assigned to an employee, including schedule, location,
/// client contact details, mission brief, and attached project files.
/// </summary>
public sealed class MissionRecord
{
    public Guid Id { get; set; }
    public Guid? ProjectId { get; set; }
    public string ProjectName { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public Guid EmployeeId { get; set; }
    public string EmployeeName { get; set; } = string.Empty;
    public string EmployeeDepartment { get; set; } = string.Empty;
    public string Location { get; set; } = string.Empty;
    public DateTime ScheduledAt { get; set; }
    public string ClientName { get; set; } = string.Empty;
    public string ClientContact { get; set; } = string.Empty;
    public string Brief { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public Guid CreatedById { get; set; }
    public string CreatedByName { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;

    public List<MissionFileRecord> Files { get; set; } = [];
    public List<MissionTaskRecord> Tasks { get; set; } = [];
    public List<MissionNoteRecord> Notes { get; set; } = [];
}

/// <summary>
/// Metadata for a project file attached to a field mission and stored under App_Data.
/// </summary>
public sealed class MissionFileRecord
{
    public Guid Id { get; set; }
    public Guid MissionId { get; set; }
    public string FileName { get; set; } = string.Empty;
    public string StoredFileName { get; set; } = string.Empty;
    public string ContentType { get; set; } = "application/octet-stream";
    public long SizeBytes { get; set; }
    public DateTime UploadedAtUtc { get; set; } = DateTime.UtcNow;

    public MissionRecord? Mission { get; set; }
}

/// <summary>
/// A required action/task item recorded on a field mission.
/// </summary>
public sealed class MissionTaskRecord
{
    public Guid Id { get; set; }
    public Guid MissionId { get; set; }
    public string Title { get; set; } = string.Empty;
    public bool IsCompleted { get; set; }
    public Guid AddedByUserId { get; set; }
    public string AddedByName { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime? CompletedAtUtc { get; set; }

    public MissionRecord? Mission { get; set; }
}

/// <summary>
/// A timestamped field note added on a mission by the assigned employee or management.
/// </summary>
public sealed class MissionNoteRecord
{
    public Guid Id { get; set; }
    public Guid MissionId { get; set; }
    public string Content { get; set; } = string.Empty;
    public Guid AuthorId { get; set; }
    public string AuthorName { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;

    public MissionRecord? Mission { get; set; }
}

/// <summary>
/// Persisted in-app notification delivered to an employee when assigned to a task or mission.
/// </summary>
public sealed class NotificationRecord
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Type { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public string EntityType { get; set; } = string.Empty;
    public Guid EntityId { get; set; }
    public Guid? RelatedProjectId { get; set; }
    public string ItemTitle { get; set; } = string.Empty;
    public string ContextName { get; set; } = string.Empty;
    public string CreatedByName { get; set; } = string.Empty;
    public bool IsRead { get; set; }
    public DateTime? ReadAtUtc { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}
