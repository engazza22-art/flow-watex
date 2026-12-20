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
    private readonly string _projectsStorageRoot;

    public ProjectStore(IDbContextFactory<FlowDbContext> dbFactory, IWebHostEnvironment env)
    {
        _dbFactory = dbFactory;
        _projectsStorageRoot = Path.Combine(env.ContentRootPath, "App_Data", "projects");
    }

    public async Task<IReadOnlyList<Project>> GetAllAsync()
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        List<ProjectRecord> records = await db.Projects
            .AsNoTracking()
            .AsSplitQuery()
            .Include(p => p.Employees)
            .Include(p => p.Files)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.Assignees)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.DailyReports)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.Comments)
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
            CreatedByName = string.IsNullOrWhiteSpace(request.CreatedByName)
                ? createdByName
                : request.CreatedByName.Trim(),
            CreatedAtUtc = DateTime.UtcNow,
            IsApproved = true,
            ApprovedById = createdById,
            ApprovedByName = createdByName,
            ApprovedAtUtc = DateTime.UtcNow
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

    public async Task<(ProjectTask? Task, string? Error)> UpdateTaskAsync(
        Guid projectId,
        Guid taskId,
        UpdateTaskRequest request,
        Guid? actorId,
        string actorUsername)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        ProjectRecord? project = await db.Projects
            .Include(p => p.Tasks)
                .ThenInclude(t => t.Assignees)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.DailyReports)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.Comments)
            .FirstOrDefaultAsync(p => p.Id == projectId);

        if (project is null)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        ProjectTaskRecord? task = project.Tasks.FirstOrDefault(t => t.Id == taskId);
        if (task is null)
        {
            return (null, "TASK_NOT_FOUND");
        }

        task.Title = request.Title.Trim();
        task.Description = request.Description?.Trim() ?? string.Empty;
        task.StartDate = request.StartDate;
        task.DeliveryDate = request.DeliveryDate;

        db.LogAudit(
            actorId,
            actorUsername ?? string.Empty,
            "TASK_UPDATED",
            "ProjectTask",
            task.Id.ToString(),
            $"ProjectId={project.Id}; Title='{TrimForAudit(task.Title)}'; " +
            $"Start={FormatDate(task.StartDate)}; Delivery={FormatDate(task.DeliveryDate)}.");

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
            .Include(t => t.Comments)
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
            .Include(t => t.Comments)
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
            Files = (record.Files ?? [])
                .OrderBy(f => f.UploadedAtUtc)
                .Select(f => new ProjectFileDto(f.Id, f.FileName, f.ContentType, f.SizeBytes, f.UploadedAtUtc))
                .ToList(),
            CreatedById = record.CreatedById,
            CreatedByName = record.CreatedByName,
            CreatedAtUtc = record.CreatedAtUtc,
            IsApproved = record.IsApproved,
            ApprovedById = record.ApprovedById,
            ApprovedByName = record.ApprovedByName,
            ApprovedAtUtc = record.ApprovedAtUtc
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
        ProjectRecord? project = await db.Projects
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == projectId);
        if (project is null)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        ProjectTaskRecord? task = await db.ProjectTasks
            .Include(t => t.Assignees)
            .Include(t => t.DailyReports)
            .Include(t => t.Comments)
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
        bool wasAlreadyAt100 = task.DailyReports.Any(r => r.CompletionPercent >= 100);
        DateTime now = DateTime.UtcNow;

        var report = new TaskDailyReportRecord
        {
            Id = Guid.NewGuid(),
            TaskId = task.Id,
            UserId = userId,
            UserName = string.IsNullOrWhiteSpace(userName) ? "Employee" : userName.Trim(),
            ReportDate = reportDate,
            CompletionPercent = percent,
            Summary = summary,
            CreatedAtUtc = now
        };

        // EF fixes up the loaded task.DailyReports navigation from TaskId, so
        // adding it through the DbSet also updates the in-memory collection.
        db.TaskDailyReports.Add(report);

        if (percent == 100 && !wasAlreadyAt100)
        {
            string employeeDisplayName = task.Assignees
                .FirstOrDefault(a => a.UserId == userId)?.FullName
                ?? await db.Users
                    .AsNoTracking()
                    .Where(u => u.Id == userId)
                    .Select(u => u.FullName)
                    .FirstOrDefaultAsync()
                ?? report.UserName;

            if (string.IsNullOrWhiteSpace(employeeDisplayName))
            {
                employeeDisplayName = report.UserName;
            }

            List<Guid> managementUserIds = await db.Users
                .AsNoTracking()
                .Where(u => u.Role == UserRoles.Management && u.IsActive && u.Id != userId)
                .Select(u => u.Id)
                .ToListAsync();

            string rawMessage =
                $"أتمّ {employeeDisplayName} مهمة «{task.Title}» ضمن مشروع «{project.Name}» بنسبة 100%. {summary}";
            string notificationMessage = rawMessage.Length <= 600 ? rawMessage : rawMessage[..597] + "...";

            foreach (Guid managerId in managementUserIds)
            {
                db.QueueNotification(
                    managerId,
                    NotificationTypes.TaskCompleted,
                    "تم إتمام مهمة بنسبة 100%",
                    notificationMessage,
                    "ProjectTask",
                    task.Id,
                    project.Id,
                    task.Title,
                    project.Name,
                    employeeDisplayName,
                    now);
            }
        }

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

    public async Task<(ProjectTask? Task, string? Error)> ApproveTaskDailyReportAsync(
        Guid projectId,
        Guid taskId,
        Guid reportId,
        Guid approverId,
        string approverName,
        Guid? actorId = null,
        string? actorUsername = null)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        ProjectRecord? project = await db.Projects
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == projectId);

        if (project is null)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        ProjectTaskRecord? task = await db.ProjectTasks
            .Include(t => t.Assignees)
            .Include(t => t.DailyReports)
            .Include(t => t.Comments)
            .FirstOrDefaultAsync(t => t.Id == taskId && t.ProjectId == projectId);

        if (task is null)
        {
            return (null, "TASK_NOT_FOUND");
        }

        TaskDailyReportRecord? report = task.DailyReports.FirstOrDefault(r => r.Id == reportId);
        if (report is null)
        {
            return (null, "REPORT_NOT_FOUND");
        }

        if (report.CompletionPercent < 100)
        {
            return (null, "REPORT_NOT_COMPLETE");
        }

        if (!report.IsApproved)
        {
            DateTime now = DateTime.UtcNow;
            string safeApprover = string.IsNullOrWhiteSpace(approverName) ? "الإدارة" : approverName.Trim();
            report.IsApproved = true;
            report.ApprovedById = approverId;
            report.ApprovedByName = safeApprover;
            report.ApprovedAtUtc = now;

            string previousStatus = task.Status;
            task.Status = TaskStatuses.Done;

            if (report.UserId != Guid.Empty && report.UserId != approverId)
            {
                string rawMessage =
                    $"اعتمدت الإدارة تقريرك اليومي بنسبة 100% لمهمة «{task.Title}» ضمن مشروع «{project.Name}».";
                db.QueueNotification(
                    report.UserId,
                    NotificationTypes.ReportApproved,
                    "تم اعتماد تقريرك اليومي وإتمام المهمة",
                    rawMessage.Length <= 600 ? rawMessage : rawMessage[..597] + "...",
                    "ProjectTask",
                    task.Id,
                    project.Id,
                    task.Title,
                    project.Name,
                    safeApprover,
                    now);
            }

            db.LogAudit(
                actorId,
                actorUsername ?? safeApprover,
                "TASK_DAILY_REPORT_APPROVED",
                "ProjectTask",
                task.Id.ToString(),
                $"ProjectId={task.ProjectId}; ReportId={report.Id}; ApprovedBy={safeApprover}; Status={previousStatus}->{task.Status}.");

            await db.SaveChangesAsync();
        }

        return (ToDomain(task), null);
    }

    public async Task<(ProjectTask? Task, string? Error)> AddTaskCommentAsync(
        Guid projectId,
        Guid taskId,
        Guid authorId,
        string authorName,
        CreateTaskCommentRequest request,
        Guid? actorId = null,
        string? actorUsername = null)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        ProjectRecord? project = await db.Projects
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == projectId);

        if (project is null)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        ProjectTaskRecord? task = await db.ProjectTasks
            .Include(t => t.Assignees)
            .Include(t => t.DailyReports)
            .Include(t => t.Comments)
            .FirstOrDefaultAsync(t => t.Id == taskId && t.ProjectId == projectId);

        if (task is null)
        {
            return (null, "TASK_NOT_FOUND");
        }

        string content = request.Content?.Trim() ?? string.Empty;
        if (content.Length < 2)
        {
            return (null, "INVALID_COMMENT_CONTENT");
        }

        string priority = TaskCommentPriorities.Normalize(request.Priority);
        string safeAuthorName = string.IsNullOrWhiteSpace(authorName) ? "الإدارة" : authorName.Trim();
        DateTime now = DateTime.UtcNow;

        var comment = new TaskCommentRecord
        {
            Id = Guid.NewGuid(),
            TaskId = task.Id,
            AuthorId = authorId,
            AuthorName = safeAuthorName,
            Priority = priority,
            Content = content,
            CreatedAtUtc = now
        };

        db.TaskComments.Add(comment);

        HashSet<Guid> recipientIds = task.Assignees
            .Select(a => a.UserId)
            .Where(id => id != Guid.Empty)
            .ToHashSet();

        if (task.EmployeeId != Guid.Empty)
        {
            recipientIds.Add(task.EmployeeId);
        }

        string notificationTitle = priority switch
        {
            TaskCommentPriorities.Urgent => "تعليق عاجل من الإدارة (أولوية قصوى)",
            TaskCommentPriorities.High => "توجيه مهم من الإدارة (سرعة التنفيذ)",
            _ => "تعليق جديد من الإدارة على مهمتك"
        };

        string rawMessage = $"على مهمة «{task.Title}» ضمن مشروع «{project.Name}»: {content}";
        string notificationMessage = rawMessage.Length <= 600 ? rawMessage : rawMessage[..597] + "...";

        foreach (Guid recipientId in recipientIds)
        {
            db.QueueNotification(
                recipientId,
                NotificationTypes.TaskComment,
                notificationTitle,
                notificationMessage,
                "ProjectTask",
                task.Id,
                project.Id,
                task.Title,
                project.Name,
                safeAuthorName,
                now);
        }

        db.LogAudit(
            actorId,
            actorUsername ?? safeAuthorName,
            "TASK_COMMENT_ADDED",
            "ProjectTask",
            task.Id.ToString(),
            $"ProjectId={task.ProjectId}; Priority={priority}; Notified={recipientIds.Count}; Content='{TrimForAudit(content)}'.");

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
                IsApproved = r.IsApproved,
                ApprovedById = r.ApprovedById,
                ApprovedByName = r.ApprovedByName,
                ApprovedAtUtc = r.ApprovedAtUtc,
                CreatedAtUtc = r.CreatedAtUtc
            })
            .ToList();

        int completionPercent = reports.Count > 0
            ? reports[0].CompletionPercent
            : DefaultCompletionPercent(record.Status);

        List<TaskComment> comments = (record.Comments ?? [])
            .OrderByDescending(c => c.CreatedAtUtc)
            .Select(c => new TaskComment
            {
                Id = c.Id,
                TaskId = c.TaskId,
                AuthorId = c.AuthorId,
                AuthorName = c.AuthorName,
                Priority = TaskCommentPriorities.Normalize(c.Priority),
                Content = c.Content,
                CreatedAtUtc = c.CreatedAtUtc
            })
            .ToList();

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
            DailyReports = reports,
            Comments = comments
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
            return 0;
        }

        return 0;
    }

    public async Task<(ProjectTask? Task, string? Error)> UpdateTaskAssigneesAsync(
        Guid projectId,
        Guid taskId,
        IReadOnlyList<Guid> employeeIds,
        Guid? actorId,
        string actorUsername,
        string actorFullName)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        ProjectRecord? project = await db.Projects
            .Include(p => p.Employees)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.Assignees)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.DailyReports)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.Comments)
            .FirstOrDefaultAsync(p => p.Id == projectId);

        if (project is null)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        ProjectTaskRecord? task = project.Tasks.FirstOrDefault(t => t.Id == taskId);
        if (task is null)
        {
            return (null, "TASK_NOT_FOUND");
        }

        Dictionary<Guid, ProjectEmployeeRecord> memberById = project.Employees
            .ToDictionary(e => e.UserId, e => e);

        HashSet<Guid> requestedIds = (employeeIds ?? [])
            .Where(id => id != Guid.Empty)
            .ToHashSet();

        if (requestedIds.Any(id => !memberById.ContainsKey(id)))
        {
            return (null, "EMPLOYEE_NOT_IN_PROJECT");
        }

        HashSet<Guid> previousAssigneeIds = task.Assignees
            .Select(a => a.UserId)
            .ToHashSet();
        if (task.EmployeeId != Guid.Empty)
        {
            previousAssigneeIds.Add(task.EmployeeId);
        }

        List<ProjectEmployeeRecord> assignees = requestedIds
            .Select(id => memberById[id])
            .OrderBy(a => a.FullName, StringComparer.OrdinalIgnoreCase)
            .ToList();

        ProjectEmployeeRecord? primary = assignees.FirstOrDefault();
        task.EmployeeId = primary?.UserId ?? Guid.Empty;
        task.EmployeeName = primary?.FullName ?? string.Empty;
        if (assignees.Count > 0)
        {
            task.Status = TaskStatuses.Todo;
        }

        db.ProjectTaskEmployees.RemoveRange(task.Assignees);
        task.Assignees.Clear();
        DateTime now = DateTime.UtcNow;
        string createdByLabel = string.IsNullOrWhiteSpace(actorFullName) ? actorUsername : actorFullName;
        foreach (ProjectEmployeeRecord member in assignees)
        {
            task.Assignees.Add(new ProjectTaskEmployeeRecord
            {
                TaskId = task.Id,
                UserId = member.UserId,
                FullName = member.FullName,
                Department = member.Department,
                AddedAtUtc = now
            });

            if (!previousAssigneeIds.Contains(member.UserId))
            {
                db.QueueNotification(
                    member.UserId,
                    NotificationTypes.TaskAssigned,
                    "تم تسجيل اسمك في مهمة جديدة",
                    $"تم تسجيل اسمك في مهمة «{task.Title}» ضمن مشروع «{project.Name}».",
                    "ProjectTask",
                    task.Id,
                    project.Id,
                    task.Title,
                    project.Name,
                    createdByLabel,
                    now);
            }
        }

        db.AuditLogs.Add(new AuditLogRecord
        {
            OccurredAtUtc = now,
            UserId = actorId,
            Username = actorUsername,
            Action = "TaskAssigneesUpdated",
            EntityType = "ProjectTask",
            EntityId = task.Id.ToString(),
            Details = $"Updated assignees for '{task.Title}' in '{project.Name}': {(assignees.Count > 0 ? string.Join(", ", assignees.Select(a => a.FullName)) : "Unassigned")}."
        });

        await db.SaveChangesAsync();
        return (ToDomain(task), null);
    }

    public async Task<(Project? Project, string? Error)> ApproveProjectAsync(
        Guid projectId,
        Guid? actorId,
        string actorUsername,
        string actorFullName)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        ProjectRecord? project = await db.Projects
            .Include(p => p.Employees)
            .Include(p => p.Files)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.Assignees)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.DailyReports)
            .Include(p => p.Tasks)
                .ThenInclude(t => t.Comments)
            .FirstOrDefaultAsync(p => p.Id == projectId);

        if (project is null)
        {
            return (null, "PROJECT_NOT_FOUND");
        }

        DateTime now = DateTime.UtcNow;
        project.IsApproved = true;
        project.ApprovedById = actorId;
        project.ApprovedByName = string.IsNullOrWhiteSpace(actorFullName) ? actorUsername : actorFullName;
        project.ApprovedAtUtc = now;

        db.AuditLogs.Add(new AuditLogRecord
        {
            OccurredAtUtc = now,
            UserId = actorId,
            Username = actorUsername,
            Action = "ProjectApproved",
            EntityType = "Project",
            EntityId = project.Id.ToString(),
            Details = $"Approved project '{project.Name}' as a main project."
        });

        await db.SaveChangesAsync();
        return (ToDomain(project), null);
    }

    public async Task<string?> DeleteProjectAsync(
        Guid projectId,
        Guid? actorId,
        string actorUsername)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        ProjectRecord? project = await db.Projects
            .FirstOrDefaultAsync(p => p.Id == projectId);

        if (project is null)
        {
            return "PROJECT_NOT_FOUND";
        }

        List<MissionRecord> linkedMissions = await db.Missions
            .Where(m => m.ProjectId == projectId)
            .ToListAsync();
        foreach (MissionRecord mission in linkedMissions)
        {
            mission.ProjectId = null;
        }

        List<NotificationRecord> relatedNotifications = await db.Notifications
            .Where(n => n.RelatedProjectId == projectId)
            .ToListAsync();
        if (relatedNotifications.Count > 0)
        {
            db.Notifications.RemoveRange(relatedNotifications);
        }

        db.Projects.Remove(project);
        db.AuditLogs.Add(new AuditLogRecord
        {
            OccurredAtUtc = DateTime.UtcNow,
            UserId = actorId,
            Username = actorUsername,
            Action = "ProjectDeleted",
            EntityType = "Project",
            EntityId = project.Id.ToString(),
            Details = $"Deleted project '{TrimForAudit(project.Name)}'."
        });

        await db.SaveChangesAsync();

        string projectDir = Path.Combine(_projectsStorageRoot, projectId.ToString("N"));
        if (Directory.Exists(projectDir))
        {
            try
            {
                Directory.Delete(projectDir, recursive: true);
            }
            catch
            {
                // Best-effort cleanup of on-disk files after database deletion.
            }
        }

        return null;
    }

    public async Task<(ProjectFileRecord? Meta, string? DiskPath)> GetFileAsync(Guid projectId, Guid fileId)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        ProjectFileRecord? file = await db.ProjectFiles
            .AsNoTracking()
            .FirstOrDefaultAsync(f => f.Id == fileId && f.ProjectId == projectId);
        if (file is null)
        {
            return (null, null);
        }

        string diskPath = Path.Combine(_projectsStorageRoot, projectId.ToString("N"), file.StoredFileName);
        return File.Exists(diskPath) ? (file, diskPath) : (null, null);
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
