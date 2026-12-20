using Flow.Api.Data;
using Flow.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Flow.Api.Services;

/// <summary>
/// Periodically checks whether the local clock has reached 4:00 PM (16:00).
/// For every active employee with at least one unfinished assigned task who
/// has not submitted a daily report today, queues a single reminder notification
/// for the day (idempotent across restarts).
/// </summary>
public sealed class DailyReportReminderService(
    IDbContextFactory<FlowDbContext> dbFactory,
    ILogger<DailyReportReminderService> logger) : BackgroundService
{
    private static readonly TimeSpan ReminderTimeOfDay = TimeSpan.FromHours(16); // 4:00 PM local time
    private static readonly TimeSpan PollInterval = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Brief delay so database creation/seeding finishes first.
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
        }
        catch (OperationCanceledException)
        {
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await CheckAndSendRemindersAsync(DateTime.Now, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Failed while running daily report reminder check.");
            }

            try
            {
                await Task.Delay(PollInterval, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }

    public async Task<int> CheckAndSendRemindersAsync(
        DateTime localNow,
        CancellationToken cancellationToken = default)
    {
        if (localNow.TimeOfDay < ReminderTimeOfDay)
        {
            return 0;
        }

        DateTime todayLocal = localNow.Date;
        DateTime tomorrowLocal = todayLocal.AddDays(1);
        DateTime todayStartUtc = DateTime.SpecifyKind(todayLocal, DateTimeKind.Local).ToUniversalTime();
        DateTime tomorrowStartUtc = DateTime.SpecifyKind(tomorrowLocal, DateTimeKind.Local).ToUniversalTime();

        await using FlowDbContext db = await dbFactory.CreateDbContextAsync(cancellationToken);

        List<Guid> activeEmployeeIds = await db.Users
            .AsNoTracking()
            .Where(u => u.Role == UserRoles.Employee && u.IsActive)
            .Select(u => u.Id)
            .ToListAsync(cancellationToken);

        if (activeEmployeeIds.Count == 0)
        {
            return 0;
        }

        HashSet<Guid> reportedTodayUserIds = (await db.TaskDailyReports
            .AsNoTracking()
            .Where(r => r.ReportDate >= todayLocal && r.ReportDate < tomorrowLocal)
            .Select(r => r.UserId)
            .Distinct()
            .ToListAsync(cancellationToken))
            .ToHashSet();

        HashSet<Guid> alreadyRemindedUserIds = (await db.Notifications
            .AsNoTracking()
            .Where(n =>
                n.Type == NotificationTypes.DailyReportReminder &&
                n.CreatedAtUtc >= todayStartUtc &&
                n.CreatedAtUtc < tomorrowStartUtc)
            .Select(n => n.UserId)
            .Distinct()
            .ToListAsync(cancellationToken))
            .ToHashSet();

        List<Guid> candidateEmployeeIds = activeEmployeeIds
            .Where(id => !reportedTodayUserIds.Contains(id) && !alreadyRemindedUserIds.Contains(id))
            .ToList();

        if (candidateEmployeeIds.Count == 0)
        {
            return 0;
        }

        List<ProjectTaskRecord> openTasks = await db.ProjectTasks
            .AsNoTracking()
            .Include(t => t.Project)
            .Include(t => t.Assignees)
            .Where(t => t.Status != TaskStatuses.Done)
            .ToListAsync(cancellationToken);

        int queuedCount = 0;
        DateTime nowUtc = DateTime.UtcNow;

        foreach (Guid employeeId in candidateEmployeeIds)
        {
            List<ProjectTaskRecord> employeeTasks = openTasks
                .Where(t =>
                    t.EmployeeId == employeeId ||
                    t.Assignees.Any(a => a.UserId == employeeId))
                .OrderByDescending(t => string.Equals(t.Status, TaskStatuses.InProgress, StringComparison.OrdinalIgnoreCase))
                .ThenBy(t => t.CreatedAtUtc)
                .ToList();

            if (employeeTasks.Count == 0)
            {
                continue;
            }

            ProjectTaskRecord targetTask = employeeTasks[0];
            string projectName = targetTask.Project?.Name ?? string.Empty;
            string message = employeeTasks.Count == 1
                ? $"تذكير الساعة 4:00 مساءً: لم تقم بتسجيل التقرير اليومي بعد لمهمة «{targetTask.Title}»."
                : $"تذكير الساعة 4:00 مساءً: لم تقم بتسجيل التقرير اليومي بعد. لديك {employeeTasks.Count} مهام غير مكتملة — اضغط لفتح «{targetTask.Title}».";

            db.QueueNotification(
                employeeId,
                NotificationTypes.DailyReportReminder,
                "تذكير بتسجيل التقرير اليومي",
                message,
                "ProjectTask",
                targetTask.Id,
                targetTask.ProjectId,
                targetTask.Title,
                projectName,
                "Flow System",
                nowUtc);

            queuedCount++;
        }

        if (queuedCount > 0)
        {
            db.LogAudit(
                null,
                "system",
                "DAILY_REPORT_REMINDERS_SENT",
                "Notification",
                todayLocal.ToString("yyyy-MM-dd"),
                $"Sent daily 4:00 PM report reminder to {queuedCount} employee(s).");

            await db.SaveChangesAsync(cancellationToken);
            logger.LogInformation(
                "Sent {Count} daily 4:00 PM report reminder notification(s) for {Date}.",
                queuedCount,
                todayLocal.ToString("yyyy-MM-dd"));
        }

        return queuedCount;
    }
}
