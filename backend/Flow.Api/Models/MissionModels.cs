using System.ComponentModel.DataAnnotations;

namespace Flow.Api.Models;

public static class MissionStatuses
{
    public const string Scheduled = "Scheduled";
    public const string InProgress = "InProgress";
    public const string Completed = "Completed";
    public const string Cancelled = "Cancelled";

    public static bool IsValid(string? status) =>
        status is not null &&
        (string.Equals(status, Scheduled, StringComparison.OrdinalIgnoreCase) ||
         string.Equals(status, InProgress, StringComparison.OrdinalIgnoreCase) ||
         string.Equals(status, Completed, StringComparison.OrdinalIgnoreCase) ||
         string.Equals(status, Cancelled, StringComparison.OrdinalIgnoreCase));

    public static string Normalize(string? status)
    {
        if (string.Equals(status, InProgress, StringComparison.OrdinalIgnoreCase))
        {
            return InProgress;
        }

        if (string.Equals(status, Completed, StringComparison.OrdinalIgnoreCase))
        {
            return Completed;
        }

        if (string.Equals(status, Cancelled, StringComparison.OrdinalIgnoreCase))
        {
            return Cancelled;
        }

        return Scheduled;
    }
}

public sealed record MissionFileDto(
    Guid Id,
    string FileName,
    string ContentType,
    long SizeBytes,
    DateTime UploadedAtUtc
);

public sealed record MissionTaskDto(
    Guid Id,
    string Title,
    bool IsCompleted,
    string AddedByName,
    DateTime CreatedAtUtc,
    DateTime? CompletedAtUtc
);

public sealed record MissionNoteDto(
    Guid Id,
    string Content,
    string AuthorName,
    DateTime CreatedAtUtc
);

public sealed record MissionDto(
    Guid Id,
    Guid? ProjectId,
    string ProjectName,
    string Title,
    Guid EmployeeId,
    string EmployeeName,
    string EmployeeDepartment,
    string Location,
    DateTime ScheduledAt,
    string ClientName,
    string ClientContact,
    string Brief,
    string Status,
    IReadOnlyList<MissionFileDto> Files,
    IReadOnlyList<MissionTaskDto> Tasks,
    IReadOnlyList<MissionNoteDto> Notes,
    Guid CreatedById,
    string CreatedByName,
    DateTime CreatedAtUtc
);

public sealed class UpdateMissionStatusRequest
{
    [Required]
    public string Status { get; set; } = MissionStatuses.Scheduled;
}

public sealed class AddMissionTaskRequest
{
    [Required]
    [MaxLength(240)]
    public string Title { get; set; } = string.Empty;
}

public sealed class ToggleMissionTaskRequest
{
    public bool IsCompleted { get; set; }
}

public sealed class UpdateMissionBriefRequest
{
    [MaxLength(2000)]
    public string Brief { get; set; } = string.Empty;
}

public sealed class AddMissionNoteRequest
{
    [Required]
    [MaxLength(2000)]
    public string Content { get; set; } = string.Empty;
}

public sealed class UpdateMissionClientContactRequest
{
    [MaxLength(120)]
    public string? ClientName { get; set; }

    [Required]
    [MaxLength(200)]
    public string ClientContact { get; set; } = string.Empty;
}
