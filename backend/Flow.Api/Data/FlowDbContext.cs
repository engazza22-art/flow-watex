using Flow.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Flow.Api.Data;

/// <summary>
/// SQL Server database (LocalDB in development) holding every persisted
/// entity in the Flow application.
/// </summary>
public sealed class FlowDbContext(DbContextOptions<FlowDbContext> options) : DbContext(options)
{
    public DbSet<UserAccount> Users => Set<UserAccount>();
    public DbSet<ProjectRecord> Projects => Set<ProjectRecord>();
    public DbSet<ProjectEmployeeRecord> ProjectEmployees => Set<ProjectEmployeeRecord>();
    public DbSet<ProjectTaskRecord> ProjectTasks => Set<ProjectTaskRecord>();
    public DbSet<ProjectTaskEmployeeRecord> ProjectTaskEmployees => Set<ProjectTaskEmployeeRecord>();
    public DbSet<ProjectFileRecord> ProjectFiles => Set<ProjectFileRecord>();
    public DbSet<TaskDailyReportRecord> TaskDailyReports => Set<TaskDailyReportRecord>();
    public DbSet<TaskCommentRecord> TaskComments => Set<TaskCommentRecord>();
    public DbSet<MissionRecord> Missions => Set<MissionRecord>();
    public DbSet<MissionFileRecord> MissionFiles => Set<MissionFileRecord>();
    public DbSet<MissionTaskRecord> MissionTasks => Set<MissionTaskRecord>();
    public DbSet<MissionNoteRecord> MissionNotes => Set<MissionNoteRecord>();
    public DbSet<NotificationRecord> Notifications => Set<NotificationRecord>();
    public DbSet<AuditLogRecord> AuditLogs => Set<AuditLogRecord>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<UserAccount>(entity =>
        {
            entity.ToTable("Users");
            entity.HasKey(u => u.Id);
            entity.Property(u => u.Username).HasMaxLength(64).IsRequired();
            entity.HasIndex(u => u.Username).IsUnique();
            entity.Property(u => u.FullName).HasMaxLength(120).IsRequired();
            entity.Property(u => u.Role).HasMaxLength(32).IsRequired();
            entity.Property(u => u.JobTitle).HasMaxLength(32).IsRequired();
            entity.Property(u => u.Department).HasMaxLength(80).IsRequired();
            entity.Property(u => u.PasswordHash).HasMaxLength(512).IsRequired();
            entity.Property(u => u.IsActive).HasDefaultValue(true);
            entity.Property(u => u.CreatedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
        });

        modelBuilder.Entity<ProjectRecord>(entity =>
        {
            entity.ToTable("Projects");
            entity.HasKey(p => p.Id);
            entity.Property(p => p.Name).HasMaxLength(120).IsRequired();
            entity.Property(p => p.Location).HasMaxLength(200);
            entity.Property(p => p.Description).HasMaxLength(1500);
            entity.Property(p => p.Status).HasMaxLength(32).IsRequired();
            entity.Property(p => p.Department).HasMaxLength(80);
            entity.Property(p => p.CreatedByName).HasMaxLength(120);
            entity.Property(p => p.CreatedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.Property(p => p.IsApproved).HasDefaultValue(true);
            entity.Property(p => p.ApprovedByName).HasMaxLength(120);
            entity.HasIndex(p => p.Status);
            entity.HasIndex(p => p.CreatedById);
        });

        modelBuilder.Entity<ProjectEmployeeRecord>(entity =>
        {
            entity.ToTable("ProjectEmployees");
            entity.HasKey(e => new { e.ProjectId, e.UserId });
            entity.Property(e => e.FullName).HasMaxLength(120).IsRequired();
            entity.Property(e => e.Department).HasMaxLength(80);
            entity.Property(e => e.AddedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(e => e.UserId);

            entity.HasOne(e => e.Project)
                .WithMany(p => p.Employees)
                .HasForeignKey(e => e.ProjectId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ProjectFileRecord>(entity =>
        {
            entity.ToTable("ProjectFiles");
            entity.HasKey(f => f.Id);
            entity.Property(f => f.FileName).HasMaxLength(260).IsRequired();
            entity.Property(f => f.StoredFileName).HasMaxLength(260).IsRequired();
            entity.Property(f => f.ContentType).HasMaxLength(120).IsRequired();
            entity.Property(f => f.UploadedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(f => f.ProjectId);

            entity.HasOne(f => f.Project)
                .WithMany(p => p.Files)
                .HasForeignKey(f => f.ProjectId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ProjectTaskRecord>(entity =>
        {
            entity.ToTable("ProjectTasks");
            entity.HasKey(t => t.Id);
            entity.Property(t => t.Title).HasMaxLength(200).IsRequired();
            entity.Property(t => t.Description).HasMaxLength(1000);
            entity.Property(t => t.Status).HasMaxLength(32).IsRequired();
            entity.Property(t => t.EmployeeName).HasMaxLength(120).IsRequired();
            entity.Property(t => t.CreatedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(t => new { t.ProjectId, t.EmployeeId });
            entity.HasIndex(t => t.Status);

            entity.HasOne(t => t.Project)
                .WithMany(p => p.Tasks)
                .HasForeignKey(t => t.ProjectId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ProjectTaskEmployeeRecord>(entity =>
        {
            entity.ToTable("ProjectTaskEmployees");
            entity.HasKey(e => new { e.TaskId, e.UserId });
            entity.Property(e => e.FullName).HasMaxLength(120).IsRequired();
            entity.Property(e => e.Department).HasMaxLength(80);
            entity.Property(e => e.AddedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(e => e.UserId);

            entity.HasOne(e => e.Task)
                .WithMany(t => t.Assignees)
                .HasForeignKey(e => e.TaskId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TaskDailyReportRecord>(entity =>
        {
            entity.ToTable("TaskDailyReports");
            entity.HasKey(r => r.Id);
            entity.Property(r => r.Id).ValueGeneratedNever();
            entity.Property(r => r.UserName).HasMaxLength(120).IsRequired();
            entity.Property(r => r.Summary).HasMaxLength(1000).IsRequired();
            entity.Property(r => r.IsApproved).HasDefaultValue(false);
            entity.Property(r => r.ApprovedByName).HasMaxLength(120);
            entity.Property(r => r.ReportDate).HasColumnType("date");
            entity.Property(r => r.CreatedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(r => new { r.TaskId, r.UserId, r.ReportDate });
            entity.HasIndex(r => r.TaskId);

            entity.HasOne(r => r.Task)
                .WithMany(t => t.DailyReports)
                .HasForeignKey(r => r.TaskId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TaskCommentRecord>(entity =>
        {
            entity.ToTable("TaskComments");
            entity.HasKey(c => c.Id);
            entity.Property(c => c.Id).ValueGeneratedNever();
            entity.Property(c => c.AuthorName).HasMaxLength(120).IsRequired();
            entity.Property(c => c.Priority).HasMaxLength(32).IsRequired();
            entity.Property(c => c.Content).HasMaxLength(1000).IsRequired();
            entity.Property(c => c.CreatedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(c => c.TaskId);

            entity.HasOne(c => c.Task)
                .WithMany(t => t.Comments)
                .HasForeignKey(c => c.TaskId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<AuditLogRecord>(entity =>
        {
            entity.ToTable("AuditLogs");
            entity.HasKey(a => a.Id);
            entity.Property(a => a.Id).ValueGeneratedOnAdd();
            entity.Property(a => a.Username).HasMaxLength(64);
            entity.Property(a => a.Action).HasMaxLength(64).IsRequired();
            entity.Property(a => a.EntityType).HasMaxLength(64).IsRequired();
            entity.Property(a => a.EntityId).HasMaxLength(64);
            entity.Property(a => a.Details).HasMaxLength(2000);
            entity.Property(a => a.IpAddress).HasMaxLength(64);
            entity.Property(a => a.OccurredAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(a => a.OccurredAtUtc);
            entity.HasIndex(a => new { a.EntityType, a.EntityId });
        });

        modelBuilder.Entity<MissionRecord>(entity =>
        {
            entity.ToTable("Missions");
            entity.HasKey(m => m.Id);
            entity.Property(m => m.ProjectName).HasMaxLength(160);
            entity.Property(m => m.Title).HasMaxLength(200).IsRequired();
            entity.Property(m => m.EmployeeName).HasMaxLength(120).IsRequired();
            entity.Property(m => m.EmployeeDepartment).HasMaxLength(80);
            entity.Property(m => m.Location).HasMaxLength(240).IsRequired();
            entity.Property(m => m.ClientName).HasMaxLength(120);
            entity.Property(m => m.ClientContact).HasMaxLength(200).IsRequired();
            entity.Property(m => m.Brief).HasMaxLength(2000);
            entity.Property(m => m.Status).HasMaxLength(32).IsRequired();
            entity.Property(m => m.CreatedByName).HasMaxLength(120);
            entity.Property(m => m.CreatedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(m => m.EmployeeId);
            entity.HasIndex(m => m.ScheduledAt);
            entity.HasIndex(m => m.Status);
            entity.HasIndex(m => m.ProjectId);
        });

        modelBuilder.Entity<MissionFileRecord>(entity =>
        {
            entity.ToTable("MissionFiles");
            entity.HasKey(f => f.Id);
            entity.Property(f => f.Id).ValueGeneratedNever();
            entity.Property(f => f.FileName).HasMaxLength(260).IsRequired();
            entity.Property(f => f.StoredFileName).HasMaxLength(260).IsRequired();
            entity.Property(f => f.ContentType).HasMaxLength(120).IsRequired();
            entity.Property(f => f.UploadedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(f => f.MissionId);

            entity.HasOne(f => f.Mission)
                .WithMany(m => m.Files)
                .HasForeignKey(f => f.MissionId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<MissionTaskRecord>(entity =>
        {
            entity.ToTable("MissionTasks");
            entity.HasKey(t => t.Id);
            entity.Property(t => t.Id).ValueGeneratedNever();
            entity.Property(t => t.Title).HasMaxLength(240).IsRequired();
            entity.Property(t => t.AddedByName).HasMaxLength(120);
            entity.Property(t => t.IsCompleted).HasDefaultValue(false);
            entity.Property(t => t.CreatedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(t => t.MissionId);

            entity.HasOne(t => t.Mission)
                .WithMany(m => m.Tasks)
                .HasForeignKey(t => t.MissionId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<MissionNoteRecord>(entity =>
        {
            entity.ToTable("MissionNotes");
            entity.HasKey(n => n.Id);
            entity.Property(n => n.Id).ValueGeneratedNever();
            entity.Property(n => n.Content).HasMaxLength(2000).IsRequired();
            entity.Property(n => n.AuthorName).HasMaxLength(120);
            entity.Property(n => n.CreatedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(n => n.MissionId);

            entity.HasOne(n => n.Mission)
                .WithMany(m => m.Notes)
                .HasForeignKey(n => n.MissionId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<NotificationRecord>(entity =>
        {
            entity.ToTable("Notifications");
            entity.HasKey(n => n.Id);
            entity.Property(n => n.Type).HasMaxLength(48).IsRequired();
            entity.Property(n => n.Title).HasMaxLength(200).IsRequired();
            entity.Property(n => n.Message).HasMaxLength(600).IsRequired();
            entity.Property(n => n.EntityType).HasMaxLength(48).IsRequired();
            entity.Property(n => n.ItemTitle).HasMaxLength(200);
            entity.Property(n => n.ContextName).HasMaxLength(200);
            entity.Property(n => n.CreatedByName).HasMaxLength(120);
            entity.Property(n => n.IsRead).HasDefaultValue(false);
            entity.Property(n => n.CreatedAtUtc).HasDefaultValueSql("SYSUTCDATETIME()");
            entity.HasIndex(n => new { n.UserId, n.IsRead, n.CreatedAtUtc });
        });
    }

    /// <summary>
    /// Queues an employee notification in the same SaveChanges transaction as the underlying entity change.
    /// </summary>
    public void QueueNotification(
        Guid userId,
        string type,
        string title,
        string message,
        string entityType,
        Guid entityId,
        Guid? relatedProjectId,
        string itemTitle,
        string contextName,
        string createdByName,
        DateTime? createdAtUtc = null)
    {
        if (userId == Guid.Empty)
        {
            return;
        }

        Notifications.Add(new NotificationRecord
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Type = type,
            Title = title,
            Message = message,
            EntityType = entityType,
            EntityId = entityId,
            RelatedProjectId = relatedProjectId,
            ItemTitle = itemTitle,
            ContextName = contextName,
            CreatedByName = createdByName,
            IsRead = false,
            CreatedAtUtc = createdAtUtc ?? DateTime.UtcNow
        });
    }

    /// <summary>
    /// Queues an audit row; it is persisted with the next SaveChanges call so
    /// the activity trail and the business change succeed or fail together.
    /// </summary>
    public void LogAudit(
        Guid? userId,
        string username,
        string action,
        string entityType,
        string entityId,
        string details,
        string? ipAddress = null)
    {
        AuditLogs.Add(new AuditLogRecord
        {
            OccurredAtUtc = DateTime.UtcNow,
            UserId = userId,
            Username = username,
            Action = action,
            EntityType = entityType,
            EntityId = entityId,
            Details = details,
            IpAddress = ipAddress
        });
    }
}
