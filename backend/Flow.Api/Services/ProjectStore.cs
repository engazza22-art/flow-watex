using Flow.Api.Data;
using Flow.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Flow.Api.Services;

/// <summary>
/// SQL Server-backed project repository. Projects, assigned employees, tasks
/// and audit entries are stored in dedicated relational tables.
/// </summary>
public sealed class ProjectStore
{
    private readonly IDbContextFactory<FlowDbContext> _dbFactory;

    public ProjectStore(IDbContextFactory<FlowDbContext> dbFactory)
    {
        _dbFactory = dbFactory;
    }

    public async Task<IReadOnlyList<Project>> GetAllAsync()
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        List<ProjectRecord> records = await db.Projects
            .AsNoTracking()
            .AsSplitQuery()
            .Include(p => p.Employees)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.Assignees)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.DailyReports)
            .ToListAsync();

        return records
            .OrderByDescending(p => p.CreatedAtUtc)
            .ThenBy(p => p.Name, StringComparer.OrdinalIgnoreCase)
            .Select(ToDomain)
            .ToList();
    }

    public async Task<(Project? Project, string? Error)> CreateAsync(
        CreateProjectRequest request,
        IReadOnlyList<ProjectMember> employees,
        Guid createdById,
        string createdByName,
        string department)
    {
        var project = new ProjectRecord
        {
            Id = Guid.NewGuid(),
            Name = request.Name.Trim(),
            Location = request.Location?.Trim() ?? string.Empty,
            Description = request.Description?.Trim() ?? string.Empty,
            Status = ProjectStatuses.Normalize(request.Status),
            Department = department,
            StartDate = request.StartDate,
            DeliveryDate = request.DeliveryDate,
            CreatedById = createdById,
            CreatedByName = createdByName,
            CreatedAtUtc = DateTime.UtcNow
        };

        project.Employees = employees
            .Select(employee => new ProjectEmployeeRecord
            {
                ProjectId = project.Id,
                UserId = employee.Id,
                FullName = employee.FullName,
                Department = employee.Department,
                AddedAtUtc = DateTime.UtcNow
            })
            .ToList();

        Dictionary<Guid, ProjectEmployeeRecord> memberById = project.Employees
            .ToDictionary(e => e.UserId, e => e);

        var tasks = new List<ProjectTaskRecord>();
        DateTime now = DateTime.UtcNow;
        foreach (CreateProjectTaskItem item in request.Tasks ?? [])
        {
            string title = item.Title?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(title))
            {
                continue;
            }

            HashSet<Guid> requestedIds = (item.EmployeeIds ?? [])
                .Where(id => id != Guid.Empty)
                .ToHashSet();

            if (requestedIds.Any(id => !memberById.ContainsKey(id)))
            {
                return (null, "EMPLOYEE_NOT_IN_PROJECT");
            }

            if (item.StartDate.HasValue &&
                item.DeliveryDate.HasValue &&
                item.DeliveryDate.Value < item.StartDate.Value)
            {
                return (null, "INVALID_DATE_RANGE");
            }

            List<ProjectEmployeeRecord> assignees = requestedIds
                .Select(id => memberById[id])
                .OrderBy(a => a.FullName, StringComparer.OrdinalIgnoreCase)
                .ToList();

            ProjectEmployeeRecord? primary = assignees.FirstOrDefault();
            var task = new ProjectTaskRecord
            {
                Id = Guid.NewGuid(),
                ProjectId = project.Id,
                Title = title,
                Description = item.Description?.Trim() ?? string.Empty,
                Status = TaskStatuses.Todo,
                EmployeeId = primary?.UserId ?? Guid.Empty,
                EmployeeName = primary?.FullName ?? string.Empty,
                StartDate = item.StartDate,
                DeliveryDate = item.DeliveryDate,
                CreatedAtUtc = now
            };

            task.Assignees = assignees
                .Select(a => new ProjectTaskEmployeeRecord
                {
                    TaskId = task.Id,
                    UserId = a.UserId,
                    FullName = a.FullName,
                    Department = a.Department,
                    AddedAtUtc = now
                })
                .ToList();

            tasks.Add(task);
        }

        project.Tasks = tasks;

        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        db.Projects.Add(project);

        string actorUsername = await db.Users
            .Where(u => u.Id == createdById)
            .Select(u => u.Username)
            .FirstOrDefaultAsync() ?? createdByName;

        db.LogAudit(
            createdById,
            actorUsername,
            "PROJECT_CREATED",
            "Project",
            project.Id.ToString(),
            $"Name='{project.Name}'; Status={project.Status}; Employees={project.Employees.Count}; Tasks={project.Tasks.Count}.");

        foreach (ProjectTaskRecord createdTask in project.Tasks)
        {
            foreach (ProjectTaskEmployeeRecord assignee in createdTask.Assignees)
            {
                db.QueueNotification(
                    assignee.UserId,
                    NotificationTypes.TaskAssigned,
                    "تم تسجيل اسمك في مهمة جديدة",
                    $"تم تسجيل اسمك في مهمة «{createdTask.Title}» ضمن مشروع «{project.Name}».",
                    "ProjectTask",
                    createdTask.Id,
                    project.Id,
                    createdTask.Title,
                    project.Name,
                    createdByName);
            }
        }

        await db.SaveChangesAsync();
        return (ToDomain(project), null);
    }

    public async Task<(Project? Project, string? Error)> AddEmployeesAsync(
        Guid projectId,
        IReadOnlyList<ProjectMember> employees,
        Guid? actorId = null,
        string? actorUsername = null)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        ProjectRecord? project = await db.Projects
            .Include(p => p.Employees)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.Assignees)
            .FirstOrDefaultAsync(p => p.Id == projectId);

        if (project is null)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        HashSet<Guid> existingIds = project.Employees
            .Select(e => e.UserId)
            .ToHashSet();

        List<ProjectMember> toAdd = employees
            .Where(e => !existingIds.Contains(e.Id))
            .GroupBy(e => e.Id)
            .Select(g => g.First())
            .ToList();

        if (toAdd.Count == 0)
        {
            return (null, "EMPLOYEES_ALREADY_ASSIGNED");
        }

        DateTime addedAtUtc = DateTime.UtcNow;
        foreach (ProjectMember employee in toAdd)
        {
            project.Employees.Add(new ProjectEmployeeRecord
            {
                ProjectId = project.Id,
                UserId = employee.Id,
                FullName = employee.FullName,
                Department = employee.Department,
                AddedAtUtc = addedAtUtc
            });
        }

        db.LogAudit(
            actorId,
            actorUsername ?? string.Empty,
            "PROJECT_EMPLOYEES_ADDED",
            "Project",
            project.Id.ToString(),
            $"Added: {string.Join(", ", toAdd.Select(e => e.FullName))}.");

        await db.SaveChangesAsync();
        return (ToDomain(project), null);
    }

    public async Task<(ProjectTask? Task, string? Error)> AddTaskAsync(
        Guid projectId,
        CreateTaskRequest request,
        Guid? actorId = null,
        string? actorUsername = null)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        ProjectRecord? project = await db.Projects
            .Include(p => p.Employees)
            .FirstOrDefaultAsync(p => p.Id == projectId);

        if (project is null)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        HashSet<Guid> requestedIds = (request.EmployeeIds ?? [])
            .Where(id => id != Guid.Empty)
            .ToHashSet();
        if (requestedIds.Count == 0 && request.EmployeeId.HasValue && request.EmployeeId.Value != Guid.Empty)
        {
            requestedIds.Add(request.EmployeeId.Value);
        }

        if (requestedIds.Count == 0)
        {
            return (null, "NO_VALID_EMPLOYEES");
        }

        List<ProjectEmployeeRecord> assignees = project.Employees
            .Where(e => requestedIds.Contains(e.UserId))
            .GroupBy(e => e.UserId)
            .Select(g => g.First())
            .ToList();

        if (assignees.Count == 0)
        {
            return (null, "EMPLOYEE_NOT_IN_PROJECT");
        }

        ProjectEmployeeRecord primary = assignees[0];
        DateTime now = DateTime.UtcNow;
        var task = new ProjectTaskRecord
        {
            Id = Guid.NewGuid(),
            ProjectId = project.Id,
            Title = request.Title.Trim(),
            Description = request.Description?.Trim() ?? string.Empty,
            Status = TaskStatuses.Normalize(request.Status),
            EmployeeId = primary.UserId,
            EmployeeName = primary.FullName,
            StartDate = request.StartDate,
            DeliveryDate = request.DeliveryDate,
            CreatedAtUtc = now,
            Assignees = assignees.Select(a => new ProjectTaskEmployeeRecord
            {
                UserId = a.UserId,
                FullName = a.FullName,
                Department = a.Department,
                AddedAtUtc = now
            }).ToList()
        };

        db.ProjectTasks.Add(task);
        db.LogAudit(
            actorId,
            actorUsername ?? string.Empty,
            "TASK_CREATED",
            "ProjectTask",
            task.Id.ToString(),
            $"ProjectId={project.Id}; Assignees='{string.Join(", ", assignees.Select(a => a.FullName))}'; Title='{task.Title}'; " +
            $"Start={FormatDate(task.StartDate)}; Delivery={FormatDate(task.DeliveryDate)}.");

        string createdByLabel = string.IsNullOrWhiteSpace(actorUsername) ? project.CreatedByName : actorUsername;
        foreach (ProjectEmployeeRecord assignee in assignees)
        {
            db.QueueNotification(
                assignee.UserId,
                NotificationTypes.TaskAssigned,
                "تم تسجيل اسمك في مهمة جديدة",
                $"تم تسجيل اسمك في مهمة «{task.Title}» ضمن مشروع «{project.Name}».",
                "ProjectTask",
                task.Id,
                project.Id,
                task.Title,
                project.Name,
                createdByLabel);
        }

        await db.SaveChangesAsync();
        return (ToDomain(task), null);
    }

    public async Task<(ProjectTask? Task, string? Error)> UpdateTaskStatusAsync(
        Guid projectId,
        Guid taskId,
        string status,
        Guid? actorId = null,
        string? actorUsername = null)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        bool projectExists = await db.Projects.AnyAsync(p => p.Id == projectId);
        if (!projectExists)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        ProjectTaskRecord? task = await db.ProjectTasks
            .Include(t => t.Assignees)
            .Include(t => t.DailyReports)
            .FirstOrDefaultAsync(t => t.Id == taskId && t.ProjectId == projectId);

        if (task is null)
        {
            return (null, "TASK_NOT_FOUND");
        }

        string previousStatus = task.Status;
        task.Status = TaskStatuses.Normalize(status);

        db.LogAudit(
            actorId,
            actorUsername ?? string.Empty,
            "TASK_STATUS_CHANGED",
            "ProjectTask",
            task.Id.ToString(),
            $"ProjectId={task.ProjectId}; '{task.Title}': {previousStatus} -> {task.Status}.");

        await db.SaveChangesAsync();
        return (ToDomain(task), null);
    }

    /// <summary>
    /// Employee opening a task moves it from Todo to InProgress. Already started
    /// or completed tasks are returned unchanged (idempotent).
    /// </summary>
    public async Task<(ProjectTask? Task, string? Error)> StartTaskAsync(
        Guid projectId,
        Guid taskId,
        Guid userId,
        Guid? actorId = null,
        string? actorUsername = null)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        bool projectExists = await db.Projects.AnyAsync(p => p.Id == projectId);
        if (!projectExists)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        ProjectTaskRecord? task = await db.ProjectTasks
            .Include(t => t.Assignees)
            .Include(t => t.DailyReports)
            .FirstOrDefaultAsync(t => t.Id == taskId && t.ProjectId == projectId);

        if (task is null)
        {
            return (null, "TASK_NOT_FOUND");
        }

        bool isAssigned =
            task.EmployeeId == userId ||
            task.Assignees.Any(a => a.UserId == userId);

        if (!isAssigned)
        {
            return (null, "TASK_NOT_ASSIGNED");
        }

        if (!string.Equals(task.Status, TaskStatuses.Todo, StringComparison.OrdinalIgnoreCase))
        {
            return (ToDomain(task), null);
        }

        string previousStatus = task.Status;
        task.Status = TaskStatuses.InProgress;

        db.LogAudit(
            actorId,
            actorUsername ?? string.Empty,
            "TASK_STARTED",
            "ProjectTask",
            task.Id.ToString(),
            $"ProjectId={task.ProjectId}; '{task.Title}': {previousStatus} -> {task.Status} (opened by assignee).");

        await db.SaveChangesAsync();
        return (ToDomain(task), null);
    }

    private static Project ToDomain(ProjectRecord record) =>
        new()
        {
            Id = record.Id,
            Name = record.Name,
            Location = record.Location,
            Description = record.Description,
            Status = record.Status,
            Department = record.Department,
            StartDate = record.StartDate,
            DeliveryDate = record.DeliveryDate,
            Employees = record.Employees
                .OrderBy(e => e.FullName, StringComparer.OrdinalIgnoreCase)
                .Select(e => new ProjectMember(e.UserId, e.FullName, e.Department, e.AddedAtUtc))
                .ToList(),
            Tasks = record.Tasks
                .OrderBy(t => t.CreatedAtUtc)
                .Select(ToDomain)
                .ToList(),
            CreatedById = record.CreatedById,
            CreatedByName = record.CreatedByName,
            CreatedAtUtc = record.CreatedAtUtc
        };

    public async Task<(ProjectTask? Task, string? Error)> AddTaskDailyReportAsync(
        Guid projectId,
        Guid taskId,
        Guid userId,
        string userName,
        CreateTaskDailyReportRequest request,
        Guid? actorId = null,
        string? actorUsername = null)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        bool projectExists = await db.Projects.AnyAsync(p => p.Id == projectId);
        if (!projectExists)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        ProjectTaskRecord? task = await db.ProjectTasks
            .Include(t => t.Assignees)
            .Include(t => t.DailyReports)
            .FirstOrDefaultAsync(t => t.Id == taskId && t.ProjectId == projectId);

        if (task is null)
        {
            return (null, "TASK_NOT_FOUND");
        }

        bool isAssigned =
            task.EmployeeId == userId ||
            task.Assignees.Any(a => a.UserId == userId);

        if (!isAssigned)
        {
            return (null, "TASK_NOT_ASSIGNED");
        }

        string summary = request.Summary?.Trim() ?? string.Empty;
        if (summary.Length < 2)
        {
            return (null, "INVALID_REPORT_SUMMARY");
        }

        int percent = Math.Clamp(request.CompletionPercent, 0, 100);
        DateTime reportDate = (request.ReportDate ?? DateTime.UtcNow).Date;

        var report = new TaskDailyReportRecord
        {
            Id = Guid.NewGuid(),
            TaskId = task.Id,
            UserId = userId,
            UserName = string.IsNullOrWhiteSpace(userName) ? "Employee" : userName.Trim(),
            ReportDate = reportDate,
            CompletionPercent = percent,
            Summary = summary,
            CreatedAtUtc = DateTime.UtcNow
        };

        // EF fixes up the loaded task.DailyReports navigation from TaskId, so
        // adding it through the DbSet also updates the in-memory collection.
        db.TaskDailyReports.Add(report);

        db.LogAudit(
            actorId,
            actorUsername ?? string.Empty,
            "TASK_DAILY_REPORT_ADDED",
            "ProjectTask",
            task.Id.ToString(),
            $"ProjectId={task.ProjectId}; User={report.UserName}; Date={reportDate:yyyy-MM-dd}; Progress={percent}%; Summary='{TrimForAudit(report.Summary)}'.");

        await db.SaveChangesAsync();
        return (ToDomain(task), null);
    }

    private static ProjectTask ToDomain(ProjectTaskRecord record)
    {
        List<TaskAssignee> assignees = record.Assignees.Count > 0
            ? record.Assignees
                .OrderBy(a => a.FullName, StringComparer.OrdinalIgnoreCase)
                .Select(a => new TaskAssignee(a.UserId, a.FullName, a.Department))
                .ToList()
            : (record.EmployeeId != Guid.Empty
                ? [new TaskAssignee(record.EmployeeId, record.EmployeeName, string.Empty)]
                : []);

        TaskAssignee? primary = assignees.FirstOrDefault();

        List<TaskDailyReport> reports = (record.DailyReports ?? [])
            .OrderByDescending(r => r.ReportDate)
            .ThenByDescending(r => r.CreatedAtUtc)
            .Select(r => new TaskDailyReport
            {
                Id = r.Id,
                TaskId = r.TaskId,
                UserId = r.UserId,
                UserName = r.UserName,
                ReportDate = r.ReportDate,
                CompletionPercent = Math.Clamp(r.CompletionPercent, 0, 100),
                Summary = r.Summary,
                CreatedAtUtc = r.CreatedAtUtc
            })
            .ToList();

        int completionPercent = reports.Count > 0
            ? reports[0].CompletionPercent
            : DefaultCompletionPercent(record.Status);

        return new ProjectTask
        {
            Id = record.Id,
            Title = record.Title,
            Description = record.Description,
            Status = record.Status,
            EmployeeId = primary?.Id ?? record.EmployeeId,
            EmployeeName = primary?.FullName ?? record.EmployeeName,
            Assignees = assignees,
            StartDate = record.StartDate,
            DeliveryDate = record.DeliveryDate,
            CreatedAtUtc = record.CreatedAtUtc,
            CompletionPercent = completionPercent,
            DailyReports = reports
        };
    }

    private static int DefaultCompletionPercent(string status)
    {
        if (string.Equals(status, TaskStatuses.Done, StringComparison.OrdinalIgnoreCase))
        {
            return 100;
        }

        if (string.Equals(status, TaskStatuses.InProgress, StringComparison.OrdinalIgnoreCase))
        {
            return 25;
        }

        return 0;
    }

    private static string TrimForAudit(string value)
    {
        const int max = 180;
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }

        string trimmed = value.Trim();
        return trimmed.Length <= max ? trimmed : trimmed[..max] + "...";
    }

    private static string FormatDate(DateTime? value) =>
        value.HasValue ? value.Value.ToString("yyyy-MM-dd") : "-";
}
