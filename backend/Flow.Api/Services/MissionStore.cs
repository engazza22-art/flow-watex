using Flow.Api.Data;
using Flow.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Flow.Api.Services;

/// <summary>
/// Persists field missions and attached project files under App_Data/missions.
/// </summary>
public sealed class MissionStore
{
    private const long MaxFileSizeBytes = 25 * 1024 * 1024;
    private static readonly HashSet<string> BlockedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".exe", ".bat", ".cmd", ".ps1", ".msi", ".vbs", ".js", ".dll", ".scr", ".com"
    };

    private readonly IDbContextFactory<FlowDbContext> _dbFactory;
    private readonly string _missionsStorageRoot;

    public MissionStore(IDbContextFactory<FlowDbContext> dbFactory, IWebHostEnvironment env)
    {
        _dbFactory = dbFactory;
        _missionsStorageRoot = Path.Combine(env.ContentRootPath, "App_Data", "missions");
        Directory.CreateDirectory(_missionsStorageRoot);
    }

    public async Task<IReadOnlyList<MissionDto>> GetAllAsync()
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        List<MissionRecord> rows = await db.Missions
            .AsNoTracking()
            .Include(m => m.Files)
            .Include(m => m.Tasks)
            .Include(m => m.Notes)
            .ToListAsync();

        return rows
            .OrderByDescending(m => m.ScheduledAt)
            .ThenByDescending(m => m.CreatedAtUtc)
            .Select(ToDto)
            .ToList();
    }

    public async Task<MissionDto?> GetByIdAsync(Guid missionId)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        MissionRecord? row = await db.Missions
            .AsNoTracking()
            .Include(m => m.Files)
            .Include(m => m.Tasks)
            .Include(m => m.Notes)
            .FirstOrDefaultAsync(m => m.Id == missionId);

        return row is null ? null : ToDto(row);
    }

    public async Task<(MissionDto? Mission, string? Error)> CreateAsync(
        Guid employeeId,
        Guid? projectId,
        string? projectName,
        string? title,
        string location,
        DateTime scheduledAt,
        string? clientName,
        string clientContact,
        string? brief,
        string? status,
        IReadOnlyList<IFormFile> files,
        Guid createdById,
        string createdByName,
        string actorUsername)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();

        UserAccount? employee = await db.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == employeeId && u.IsActive);
        if (employee is null)
        {
            return (null, "EMPLOYEE_NOT_FOUND");
        }

        string resolvedProjectName = projectName?.Trim() ?? string.Empty;
        Guid? resolvedProjectId = null;
        if (projectId.HasValue && projectId.Value != Guid.Empty)
        {
            ProjectRecord? project = await db.Projects
                .AsNoTracking()
                .FirstOrDefaultAsync(p => p.Id == projectId.Value);
            if (project is null)
            {
                return (null, "PROJECT_NOT_FOUND");
            }
            resolvedProjectId = project.Id;
            if (string.IsNullOrWhiteSpace(resolvedProjectName))
            {
                resolvedProjectName = project.Name;
            }
        }

        Guid missionId = Guid.NewGuid();
        (List<MissionFileRecord> savedFiles, string? fileError) =
            await SaveUploadedFilesAsync(missionId, files);
        if (fileError is not null)
        {
            return (null, fileError);
        }

        string resolvedTitle = string.IsNullOrWhiteSpace(title)
            ? (string.IsNullOrWhiteSpace(resolvedProjectName)
                ? $"مأمورية موقع: {location.Trim()}"
                : $"مأمورية {resolvedProjectName}")
            : title.Trim();

        DateTime now = DateTime.UtcNow;
        var record = new MissionRecord
        {
            Id = missionId,
            ProjectId = resolvedProjectId,
            ProjectName = resolvedProjectName,
            Title = resolvedTitle,
            EmployeeId = employee.Id,
            EmployeeName = employee.FullName,
            EmployeeDepartment = employee.Department,
            Location = location.Trim(),
            ScheduledAt = scheduledAt,
            ClientName = clientName?.Trim() ?? string.Empty,
            ClientContact = clientContact.Trim(),
            Brief = brief?.Trim() ?? string.Empty,
            Status = MissionStatuses.Normalize(status ?? MissionStatuses.Scheduled),
            CreatedById = createdById,
            CreatedByName = createdByName,
            CreatedAtUtc = now,
            Files = savedFiles
        };

        db.Missions.Add(record);
        db.LogAudit(
            createdById,
            actorUsername,
            "MissionCreated",
            "Mission",
            record.Id.ToString(),
            $"Created mission '{record.Title}' for '{record.EmployeeName}' at '{record.Location}' ({savedFiles.Count} files).");

        db.QueueNotification(
            record.EmployeeId,
            NotificationTypes.MissionAssigned,
            "تم تسجيل اسمك في مأمورية جديدة",
            $"تم تسجيل اسمك في مأمورية «{record.Title}» في موقع «{record.Location}».",
            "Mission",
            record.Id,
            record.ProjectId,
            record.Title,
            record.Location,
            string.IsNullOrWhiteSpace(createdByName) ? actorUsername : createdByName);

        await db.SaveChangesAsync();

        return (ToDto(record), null);
    }

    public async Task<(MissionDto? Mission, string? Error)> AddFilesAsync(
        Guid missionId,
        IReadOnlyList<IFormFile> files,
        Guid? actorId,
        string actorUsername)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        MissionRecord? mission = await db.Missions
            .Include(m => m.Files)
            .Include(m => m.Tasks)
            .Include(m => m.Notes)
            .FirstOrDefaultAsync(m => m.Id == missionId);

        if (mission is null)
        {
            return (null, "MISSION_NOT_FOUND");
        }

        if (files.Count == 0)
        {
            return (null, "NO_FILES_PROVIDED");
        }

        (List<MissionFileRecord> savedFiles, string? fileError) =
            await SaveUploadedFilesAsync(mission.Id, files);
        if (fileError is not null)
        {
            return (null, fileError);
        }

        mission.Files.AddRange(savedFiles);
        db.MissionFiles.AddRange(savedFiles);
        db.LogAudit(
            actorId,
            actorUsername,
            "MissionFilesAdded",
            "Mission",
            mission.Id.ToString(),
            $"Attached {savedFiles.Count} project file(s) to mission '{mission.Title}'.");
        await db.SaveChangesAsync();

        return (ToDto(mission), null);
    }

    public async Task<(MissionDto? Mission, string? Error)> UpdateStatusAsync(
        Guid missionId,
        string status,
        Guid? actorId,
        string actorUsername)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        MissionRecord? mission = await db.Missions
            .Include(m => m.Files)
            .Include(m => m.Tasks)
            .Include(m => m.Notes)
            .FirstOrDefaultAsync(m => m.Id == missionId);

        if (mission is null)
        {
            return (null, "MISSION_NOT_FOUND");
        }

        string normalized = MissionStatuses.Normalize(status);
        string previous = mission.Status;
        mission.Status = normalized;

        db.LogAudit(
            actorId,
            actorUsername,
            "MissionStatusUpdated",
            "Mission",
            mission.Id.ToString(),
            $"Updated mission '{mission.Title}' status from {previous} to {normalized}.");
        await db.SaveChangesAsync();

        return (ToDto(mission), null);
    }

    public async Task<(MissionDto? Mission, string? Error)> AddTaskAsync(
        Guid missionId,
        string title,
        Guid actorId,
        string actorName,
        string actorUsername)
    {
        string trimmedTitle = title?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(trimmedTitle))
        {
            return (null, "MISSION_TASK_TITLE_REQUIRED");
        }

        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        MissionRecord? mission = await db.Missions
            .Include(m => m.Files)
            .Include(m => m.Tasks)
            .Include(m => m.Notes)
            .FirstOrDefaultAsync(m => m.Id == missionId);

        if (mission is null)
        {
            return (null, "MISSION_NOT_FOUND");
        }

        var task = new MissionTaskRecord
        {
            Id = Guid.NewGuid(),
            MissionId = mission.Id,
            Title = trimmedTitle,
            IsCompleted = false,
            AddedByUserId = actorId,
            AddedByName = string.IsNullOrWhiteSpace(actorName) ? actorUsername : actorName,
            CreatedAtUtc = DateTime.UtcNow
        };

        mission.Tasks.Add(task);
        db.MissionTasks.Add(task);
        db.LogAudit(
            actorId == Guid.Empty ? null : actorId,
            actorUsername,
            "MissionTaskAdded",
            "Mission",
            mission.Id.ToString(),
            $"Added required task '{task.Title}' to mission '{mission.Title}'.");
        await db.SaveChangesAsync();

        return (ToDto(mission), null);
    }

    public async Task<(MissionDto? Mission, string? Error)> ToggleTaskAsync(
        Guid missionId,
        Guid taskId,
        bool isCompleted,
        Guid? actorId,
        string actorUsername)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        MissionRecord? mission = await db.Missions
            .Include(m => m.Files)
            .Include(m => m.Tasks)
            .Include(m => m.Notes)
            .FirstOrDefaultAsync(m => m.Id == missionId);

        if (mission is null)
        {
            return (null, "MISSION_NOT_FOUND");
        }

        MissionTaskRecord? task = mission.Tasks.FirstOrDefault(t => t.Id == taskId);
        if (task is null)
        {
            return (null, "MISSION_TASK_NOT_FOUND");
        }

        task.IsCompleted = isCompleted;
        task.CompletedAtUtc = isCompleted ? DateTime.UtcNow : null;

        db.LogAudit(
            actorId,
            actorUsername,
            "MissionTaskUpdated",
            "Mission",
            mission.Id.ToString(),
            $"Marked task '{task.Title}' {(isCompleted ? "completed" : "open")} on mission '{mission.Title}'.");
        await db.SaveChangesAsync();

        return (ToDto(mission), null);
    }

    public async Task<(MissionDto? Mission, string? Error)> UpdateBriefAsync(
        Guid missionId,
        string? brief,
        Guid? actorId,
        string actorUsername)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        MissionRecord? mission = await db.Missions
            .Include(m => m.Files)
            .Include(m => m.Tasks)
            .Include(m => m.Notes)
            .FirstOrDefaultAsync(m => m.Id == missionId);

        if (mission is null)
        {
            return (null, "MISSION_NOT_FOUND");
        }

        mission.Brief = brief?.Trim() ?? string.Empty;
        db.LogAudit(
            actorId,
            actorUsername,
            "MissionBriefUpdated",
            "Mission",
            mission.Id.ToString(),
            $"Updated brief/notes on mission '{mission.Title}'.");
        await db.SaveChangesAsync();

        return (ToDto(mission), null);
    }

    public async Task<(MissionDto? Mission, string? Error)> AddNoteAsync(
        Guid missionId,
        string content,
        Guid actorId,
        string actorName,
        string actorUsername)
    {
        string trimmed = content?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(trimmed))
        {
            return (null, "MISSION_NOTE_REQUIRED");
        }

        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        MissionRecord? mission = await db.Missions
            .Include(m => m.Files)
            .Include(m => m.Tasks)
            .Include(m => m.Notes)
            .FirstOrDefaultAsync(m => m.Id == missionId);

        if (mission is null)
        {
            return (null, "MISSION_NOT_FOUND");
        }

        var note = new MissionNoteRecord
        {
            Id = Guid.NewGuid(),
            MissionId = mission.Id,
            Content = trimmed,
            AuthorId = actorId,
            AuthorName = string.IsNullOrWhiteSpace(actorName) ? actorUsername : actorName,
            CreatedAtUtc = DateTime.UtcNow
        };

        mission.Notes.Add(note);
        db.MissionNotes.Add(note);
        db.LogAudit(
            actorId == Guid.Empty ? null : actorId,
            actorUsername,
            "MissionNoteAdded",
            "Mission",
            mission.Id.ToString(),
            $"Added note to mission '{mission.Title}'.");
        await db.SaveChangesAsync();

        return (ToDto(mission), null);
    }

    public async Task<(MissionDto? Mission, string? Error)> UpdateClientContactAsync(
        Guid missionId,
        string? clientName,
        string clientContact,
        Guid? actorId,
        string actorUsername)
    {
        string trimmedContact = clientContact?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(trimmedContact))
        {
            return (null, "CLIENT_CONTACT_REQUIRED");
        }

        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        MissionRecord? mission = await db.Missions
            .Include(m => m.Files)
            .Include(m => m.Tasks)
            .Include(m => m.Notes)
            .FirstOrDefaultAsync(m => m.Id == missionId);

        if (mission is null)
        {
            return (null, "MISSION_NOT_FOUND");
        }

        if (clientName is not null)
        {
            mission.ClientName = clientName.Trim();
        }
        mission.ClientContact = trimmedContact;

        db.LogAudit(
            actorId,
            actorUsername,
            "MissionClientContactUpdated",
            "Mission",
            mission.Id.ToString(),
            $"Updated client contact on mission '{mission.Title}'.");
        await db.SaveChangesAsync();

        return (ToDto(mission), null);
    }

    public async Task<(string? FullPath, MissionFileRecord? Meta)> GetFilePathAsync(Guid missionId, Guid fileId)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        MissionFileRecord? file = await db.MissionFiles
            .AsNoTracking()
            .FirstOrDefaultAsync(f => f.Id == fileId && f.MissionId == missionId);

        if (file is null)
        {
            return (null, null);
        }

        string safeName = Path.GetFileName(file.StoredFileName);
        string fullPath = Path.Combine(_missionsStorageRoot, missionId.ToString("N"), safeName);
        if (!File.Exists(fullPath))
        {
            return (null, file);
        }

        return (fullPath, file);
    }

    private async Task<(List<MissionFileRecord> Files, string? Error)> SaveUploadedFilesAsync(
        Guid missionId,
        IReadOnlyList<IFormFile> files)
    {
        var saved = new List<MissionFileRecord>();
        if (files.Count == 0)
        {
            return (saved, null);
        }

        string dir = Path.Combine(_missionsStorageRoot, missionId.ToString("N"));
        Directory.CreateDirectory(dir);
        List<string> writtenPaths = [];

        try
        {
            foreach (IFormFile formFile in files)
            {
                if (formFile.Length <= 0)
                {
                    continue;
                }
                if (formFile.Length > MaxFileSizeBytes)
                {
                    CleanupTempFiles(writtenPaths);
                    return ([], "FILE_TOO_LARGE");
                }

                string originalName = Path.GetFileName(formFile.FileName);
                if (string.IsNullOrWhiteSpace(originalName))
                {
                    originalName = "project-file";
                }

                string ext = Path.GetExtension(originalName);
                if (BlockedExtensions.Contains(ext))
                {
                    CleanupTempFiles(writtenPaths);
                    return ([], "UNSUPPORTED_FILE_TYPE");
                }

                Guid fileId = Guid.NewGuid();
                string storedName = $"{fileId:N}{ext}";
                string diskPath = Path.Combine(dir, storedName);

                await using (FileStream fs = File.Create(diskPath))
                {
                    await formFile.CopyToAsync(fs);
                }
                writtenPaths.Add(diskPath);

                saved.Add(new MissionFileRecord
                {
                    Id = fileId,
                    MissionId = missionId,
                    FileName = originalName,
                    StoredFileName = storedName,
                    ContentType = string.IsNullOrWhiteSpace(formFile.ContentType)
                        ? "application/octet-stream"
                        : formFile.ContentType,
                    SizeBytes = formFile.Length,
                    UploadedAtUtc = DateTime.UtcNow
                });
            }

            return (saved, null);
        }
        catch
        {
            CleanupTempFiles(writtenPaths);
            throw;
        }
    }

    private static void CleanupTempFiles(IEnumerable<string> paths)
    {
        foreach (string p in paths)
        {
            try
            {
                if (File.Exists(p)) File.Delete(p);
            }
            catch
            {
                // Ignore best-effort cleanup on rollback
            }
        }
    }

    private static MissionDto ToDto(MissionRecord record) =>
        new(
            record.Id,
            record.ProjectId,
            record.ProjectName,
            record.Title,
            record.EmployeeId,
            record.EmployeeName,
            record.EmployeeDepartment,
            record.Location,
            record.ScheduledAt,
            record.ClientName,
            record.ClientContact,
            record.Brief,
            record.Status,
            record.Files
                .OrderBy(f => f.UploadedAtUtc)
                .Select(f => new MissionFileDto(f.Id, f.FileName, f.ContentType, f.SizeBytes, f.UploadedAtUtc))
                .ToList(),
            record.Tasks
                .OrderBy(t => t.CreatedAtUtc)
                .Select(t => new MissionTaskDto(t.Id, t.Title, t.IsCompleted, t.AddedByName, t.CreatedAtUtc, t.CompletedAtUtc))
                .ToList(),
            record.Notes
                .OrderByDescending(n => n.CreatedAtUtc)
                .Select(n => new MissionNoteDto(n.Id, n.Content, n.AuthorName, n.CreatedAtUtc))
                .ToList(),
            record.CreatedById,
            record.CreatedByName,
            record.CreatedAtUtc
        );
}
