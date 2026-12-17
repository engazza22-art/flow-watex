using System.ComponentModel.DataAnnotations;

namespace Flow.Api.Models;

public static class ProjectStatuses
{
    public const string New = "New";
    public const string InProgress = "InProgress";
    public const string Completed = "Completed";
    public const string OnHold = "OnHold";

    public static bool IsValid(string? status) =>
        status is not null &&
        (string.Equals(status, New, StringComparison.OrdinalIgnoreCase) ||
         string.Equals(status, InProgress, StringComparison.OrdinalIgnoreCase) ||
         string.Equals(status, Completed, StringComparison.OrdinalIgnoreCase) ||
         string.Equals(status, OnHold, StringComparison.OrdinalIgnoreCase));

    public static string Normalize(string status)
    {
        if (string.Equals(status, InProgress, StringComparison.OrdinalIgnoreCase))
        {
            return InProgress;
        }

        if (string.Equals(status, Completed, StringComparison.OrdinalIgnoreCase))
        {
            return Completed;
        }

        if (string.Equals(status, OnHold, StringComparison.OrdinalIgnoreCase))
        {
            return OnHold;
        }

        return New;
    }
}

public static class TaskStatuses
{
    public const string Todo = "Todo";
    public const string InProgress = "InProgress";
    public const string Done = "Done";

    public static bool IsValid(string? status) =>
        status is not null &&
        (string.Equals(status, Todo, StringComparison.OrdinalIgnoreCase) ||
         string.Equals(status, InProgress, StringComparison.OrdinalIgnoreCase) ||
         string.Equals(status, Done, StringComparison.OrdinalIgnoreCase));

    public static string Normalize(string status)
    {
        if (string.Equals(status, InProgress, StringComparison.OrdinalIgnoreCase))
        {
            return InProgress;
        }

        if (string.Equals(status, Done, StringComparison.OrdinalIgnoreCase))
        {
            return Done;
        }

        return Todo;
    }
}

public sealed record ProjectMember(
    Guid Id,
    string FullName,
    string Department,
    DateTime? AddedAtUtc = null);

public sealed record TaskAssignee(Guid Id, string FullName, string Department);

public sealed class TaskDailyReport
{
    public Guid Id { get; set; }
    public Guid TaskId { get; set; }
    public Guid UserId { get; set; }
    public string UserName { get; set; } = string.Empty;
    public DateTime ReportDate { get; set; }
    public int CompletionPercent { get; set; }
    public string Summary { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class ProjectTask
{
    public Guid Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Status { get; set; } = TaskStatuses.Todo;
    // Primary/legacy assignee (first assignee) kept for compatibility.
    public Guid EmployeeId { get; set; }
    public string EmployeeName { get; set; } = string.Empty;
    public List<TaskAssignee> Assignees { get; set; } = [];
    public DateTime? StartDate { get; set; }
    public DateTime? DeliveryDate { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public int CompletionPercent { get; set; }
    public List<TaskDailyReport> DailyReports { get; set; } = [];
}

public sealed class Project
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Location { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Status { get; set; } = ProjectStatuses.New;
    public string Department { get; set; } = string.Empty;
    public DateTime? StartDate { get; set; }
    public DateTime? DeliveryDate { get; set; }
    public List<ProjectMember> Employees { get; set; } = [];
    public List<ProjectTask> Tasks { get; set; } = [];
    public Guid CreatedById { get; set; }
    public string CreatedByName { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed record TaskDailyReportDto(
    Guid Id,
    Guid TaskId,
    Guid UserId,
    string UserName,
    DateTime ReportDate,
    int CompletionPercent,
    string Summary,
    DateTime CreatedAtUtc)
{
    public static TaskDailyReportDto FromReport(TaskDailyReport report) =>
        new(
            report.Id,
            report.TaskId,
            report.UserId,
            report.UserName,
            report.ReportDate,
            report.CompletionPercent,
            report.Summary,
            report.CreatedAtUtc);
}

public sealed record ProjectTaskDto(
    Guid Id,
    string Title,
    string Description,
    string Status,
    Guid EmployeeId,
    string EmployeeName,
    IReadOnlyList<TaskAssignee> Assignees,
    DateTime? StartDate,
    DateTime? DeliveryDate,
    DateTime CreatedAtUtc,
    int CompletionPercent,
    IReadOnlyList<TaskDailyReportDto> DailyReports
)
{
    public static ProjectTaskDto FromTask(ProjectTask task) =>
        new(
            task.Id,
            task.Title,
            task.Description,
            task.Status,
            task.EmployeeId,
            task.EmployeeName,
            task.Assignees,
            task.StartDate,
            task.DeliveryDate,
            task.CreatedAtUtc,
            task.CompletionPercent,
            task.DailyReports.Select(TaskDailyReportDto.FromReport).ToList()
        );
}

public sealed record ProjectDto(
    Guid Id,
    string Name,
    string Location,
    string Description,
    string Status,
    string Department,
    DateTime? StartDate,
    DateTime? DeliveryDate,
    IReadOnlyList<ProjectMember> Employees,
    IReadOnlyList<ProjectTaskDto> Tasks,
    Guid CreatedById,
    string CreatedByName,
    DateTime CreatedAtUtc
)
{
    public static ProjectDto FromProject(Project project) =>
        new(
            project.Id,
            project.Name,
            project.Location,
            project.Description,
            project.Status,
            project.Department,
            project.StartDate,
            project.DeliveryDate,
            project.Employees,
            project.Tasks.Select(ProjectTaskDto.FromTask).ToList(),
            project.CreatedById,
            project.CreatedByName,
            project.CreatedAtUtc
        );
}

public sealed class CreateProjectRequest
{
    [Required]
    [MinLength(2)]
    [MaxLength(120)]
    public string Name { get; set; } = string.Empty;

    [MaxLength(200)]
    public string Location { get; set; } = string.Empty;

    [MaxLength(1500)]
    public string Description { get; set; } = string.Empty;

    [Required]
    public string Status { get; set; } = ProjectStatuses.New;

    public DateTime? StartDate { get; set; }

    public DateTime? DeliveryDate { get; set; }

    public List<Guid> EmployeeIds { get; set; } = [];

    // Optional tasks to create with the project (all start as Todo).
    public List<CreateProjectTaskItem> Tasks { get; set; } = [];
}

public sealed class CreateProjectTaskItem
{
    [Required]
    [MinLength(2)]
    [MaxLength(200)]
    public string Title { get; set; } = string.Empty;

    [MaxLength(1000)]
    public string Description { get; set; } = string.Empty;

    // Preferred: one or more project employees assigned to this task.
    public List<Guid> EmployeeIds { get; set; } = [];

    public DateTime? StartDate { get; set; }

    public DateTime? DeliveryDate { get; set; }
}

public sealed class CreateTaskRequest
{
    [Required]
    [MinLength(2)]
    [MaxLength(200)]
    public string Title { get; set; } = string.Empty;

    [MaxLength(1000)]
    public string Description { get; set; } = string.Empty;

    [Required]
    public string Status { get; set; } = TaskStatuses.Todo;

    // Backward-compat single assignee (used when EmployeeIds is empty).
    public Guid? EmployeeId { get; set; }

    // Preferred: one or more project employees assigned to this task.
    public List<Guid> EmployeeIds { get; set; } = [];

    public DateTime? StartDate { get; set; }

    public DateTime? DeliveryDate { get; set; }
}

public sealed class UpdateTaskStatusRequest
{
    [Required]
    public string Status { get; set; } = TaskStatuses.Todo;
}

public sealed class CreateTaskDailyReportRequest
{
    public DateTime? ReportDate { get; set; }

    [Range(0, 100)]
    public int CompletionPercent { get; set; }

    [Required]
    [MinLength(2)]
    [MaxLength(1000)]
    public string Summary { get; set; } = string.Empty;
}

public sealed class AddProjectEmployeesRequest
{
    [Required]
    [MinLength(1)]
    public List<Guid> EmployeeIds { get; set; } = [];
}
