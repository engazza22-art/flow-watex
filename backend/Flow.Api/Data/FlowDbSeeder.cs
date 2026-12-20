using Flow.Api.Models;
using Flow.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace Flow.Api.Data;

/// <summary>
/// Creates the SQL database on first run and inserts Arabic demo data
/// (accounts, projects, assignments, tasks) when the tables are empty.
/// </summary>
public static class FlowDbSeeder
{
    public static async Task InitializeAsync(FlowDbContext db, PasswordHasher hasher)
    {
        await db.Database.EnsureCreatedAsync();
        await ApplySchemaPatchesAsync(db);

        List<UserAccount> users = await db.Users.ToListAsync();
        if (users.Count == 0)
        {
            users = CreateSeedUsers(hasher);
            db.Users.AddRange(users);
            await db.SaveChangesAsync();
        }

        if (!await db.Projects.AnyAsync())
        {
            db.Projects.AddRange(CreateSeedProjects(users));
            await db.SaveChangesAsync();
        }

        if (!await db.Missions.AnyAsync())
        {
            List<ProjectRecord> projects = await db.Projects.AsNoTracking().ToListAsync();
            db.Missions.AddRange(CreateSeedMissions(users, projects));
            await db.SaveChangesAsync();
        }

        if (!await db.Notifications.AnyAsync())
        {
            List<ProjectTaskRecord> seededTasks = await db.ProjectTasks
                .Include(t => t.Project)
                .Include(t => t.Assignees)
                .AsNoTracking()
                .ToListAsync();

            foreach (ProjectTaskRecord task in seededTasks)
            {
                string projName = task.Project?.Name ?? string.Empty;
                string creatorName = task.Project?.CreatedByName ?? string.Empty;
                foreach (ProjectTaskEmployeeRecord assignee in task.Assignees)
                {
                    db.QueueNotification(
                        assignee.UserId,
                        NotificationTypes.TaskAssigned,
                        "تم تسجيل اسمك في مهمة جديدة",
                        $"تم تسجيل اسمك في مهمة «{task.Title}» ضمن مشروع «{projName}».",
                        "ProjectTask",
                        task.Id,
                        task.ProjectId,
                        task.Title,
                        projName,
                        creatorName,
                        task.CreatedAtUtc);
                }
            }

            List<MissionRecord> seededMissions = await db.Missions
                .AsNoTracking()
                .Where(m => m.Status == MissionStatuses.Scheduled || m.Status == MissionStatuses.InProgress)
                .ToListAsync();

            foreach (MissionRecord mission in seededMissions)
            {
                db.QueueNotification(
                    mission.EmployeeId,
                    NotificationTypes.MissionAssigned,
                    "تم تسجيل اسمك في مأمورية جديدة",
                    $"تم تسجيل اسمك في مأمورية «{mission.Title}» في موقع «{mission.Location}».",
                    "Mission",
                    mission.Id,
                    mission.ProjectId,
                    mission.Title,
                    mission.Location,
                    mission.CreatedByName,
                    mission.CreatedAtUtc);
            }

            await db.SaveChangesAsync();
        }
    }

    private static async Task ApplySchemaPatchesAsync(FlowDbContext db)
    {
        // EnsureCreated does not alter an existing database, so add columns that
        // were introduced after the database was first created.
        // Statements inside EXEC() are compiled at run time, after the new
        // column exists, so the batch can add and populate it in one round-trip.
        await db.Database.ExecuteSqlRawAsync(
            """
            IF COL_LENGTH('ProjectEmployees', 'AddedAtUtc') IS NULL
            BEGIN
                ALTER TABLE [ProjectEmployees] ADD [AddedAtUtc] datetime2 NULL;
                EXEC('UPDATE [ProjectEmployees] SET [AddedAtUtc] = SYSUTCDATETIME() WHERE [AddedAtUtc] IS NULL;');
                EXEC('ALTER TABLE [ProjectEmployees] ALTER COLUMN [AddedAtUtc] datetime2 NOT NULL;');
                EXEC('ALTER TABLE [ProjectEmployees] ADD CONSTRAINT [DF_ProjectEmployees_AddedAtUtc] DEFAULT (SYSUTCDATETIME()) FOR [AddedAtUtc];');
            END
            """);
        await db.Database.ExecuteSqlRawAsync(
            """
            IF COL_LENGTH('ProjectTasks', 'StartDate') IS NULL
            BEGIN
                ALTER TABLE [ProjectTasks] ADD [StartDate] datetime2 NULL;
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF COL_LENGTH('ProjectTasks', 'DeliveryDate') IS NULL
            BEGIN
                ALTER TABLE [ProjectTasks] ADD [DeliveryDate] datetime2 NULL;
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF OBJECT_ID(N'[dbo].[ProjectTaskEmployees]', N'U') IS NULL
            BEGIN
                CREATE TABLE [dbo].[ProjectTaskEmployees](
                    [TaskId] uniqueidentifier NOT NULL,
                    [UserId] uniqueidentifier NOT NULL,
                    [FullName] nvarchar(120) NOT NULL,
                    [Department] nvarchar(80) NOT NULL CONSTRAINT [DF_ProjectTaskEmployees_Department] DEFAULT(N''),
                    [AddedAtUtc] datetime2 NOT NULL CONSTRAINT [DF_ProjectTaskEmployees_AddedAtUtc] DEFAULT (SYSUTCDATETIME()),
                    CONSTRAINT [PK_ProjectTaskEmployees] PRIMARY KEY ([TaskId], [UserId]),
                    CONSTRAINT [FK_ProjectTaskEmployees_ProjectTasks_TaskId] FOREIGN KEY ([TaskId]) REFERENCES [dbo].[ProjectTasks]([Id]) ON DELETE CASCADE
                );
                CREATE INDEX [IX_ProjectTaskEmployees_UserId] ON [dbo].[ProjectTaskEmployees]([UserId]);
            END
            """);

        // Backfill join rows from legacy single-assignee columns (safe when table already exists).
        await db.Database.ExecuteSqlRawAsync(
            """
            IF OBJECT_ID(N'[dbo].[ProjectTaskEmployees]', N'U') IS NOT NULL
               AND COL_LENGTH('ProjectTasks', 'EmployeeId') IS NOT NULL
            BEGIN
                EXEC('
                    INSERT INTO [dbo].[ProjectTaskEmployees] ([TaskId], [UserId], [FullName], [Department], [AddedAtUtc])
                    SELECT t.[Id], t.[EmployeeId], t.[EmployeeName], ISNULL(pe.[Department], N''''), ISNULL(t.[CreatedAtUtc], SYSUTCDATETIME())
                    FROM [dbo].[ProjectTasks] t
                    LEFT JOIN [dbo].[ProjectEmployees] pe ON pe.[ProjectId] = t.[ProjectId] AND pe.[UserId] = t.[EmployeeId]
                    WHERE t.[EmployeeId] <> ''00000000-0000-0000-0000-000000000000''
                      AND NOT EXISTS (
                          SELECT 1 FROM [dbo].[ProjectTaskEmployees] te WHERE te.[TaskId] = t.[Id] AND te.[UserId] = t.[EmployeeId]
                      );
                ');
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF COL_LENGTH('Projects', 'IsApproved') IS NULL
            BEGIN
                ALTER TABLE [Projects] ADD [IsApproved] bit NOT NULL CONSTRAINT [DF_Projects_IsApproved] DEFAULT(1);
            END
            IF COL_LENGTH('Projects', 'ApprovedById') IS NULL
            BEGIN
                ALTER TABLE [Projects] ADD [ApprovedById] uniqueidentifier NULL;
            END
            IF COL_LENGTH('Projects', 'ApprovedByName') IS NULL
            BEGIN
                ALTER TABLE [Projects] ADD [ApprovedByName] nvarchar(120) NOT NULL CONSTRAINT [DF_Projects_ApprovedByName] DEFAULT(N'');
            END
            IF COL_LENGTH('Projects', 'ApprovedAtUtc') IS NULL
            BEGIN
                ALTER TABLE [Projects] ADD [ApprovedAtUtc] datetime2 NULL;
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF OBJECT_ID(N'[dbo].[ProjectFiles]', N'U') IS NULL
            BEGIN
                CREATE TABLE [dbo].[ProjectFiles](
                    [Id] uniqueidentifier NOT NULL,
                    [ProjectId] uniqueidentifier NOT NULL,
                    [FileName] nvarchar(260) NOT NULL,
                    [StoredFileName] nvarchar(260) NOT NULL,
                    [ContentType] nvarchar(120) NOT NULL,
                    [SizeBytes] bigint NOT NULL,
                    [UploadedAtUtc] datetime2 NOT NULL CONSTRAINT [DF_ProjectFiles_UploadedAtUtc] DEFAULT (SYSUTCDATETIME()),
                    CONSTRAINT [PK_ProjectFiles] PRIMARY KEY ([Id]),
                    CONSTRAINT [FK_ProjectFiles_Projects_ProjectId] FOREIGN KEY ([ProjectId]) REFERENCES [dbo].[Projects]([Id]) ON DELETE CASCADE
                );
                CREATE INDEX [IX_ProjectFiles_ProjectId] ON [dbo].[ProjectFiles]([ProjectId]);
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF OBJECT_ID(N'[dbo].[Missions]', N'U') IS NULL
            BEGIN
                CREATE TABLE [dbo].[Missions](
                    [Id] uniqueidentifier NOT NULL,
                    [ProjectId] uniqueidentifier NULL,
                    [ProjectName] nvarchar(160) NOT NULL CONSTRAINT [DF_Missions_ProjectName] DEFAULT(N''),
                    [Title] nvarchar(200) NOT NULL,
                    [EmployeeId] uniqueidentifier NOT NULL,
                    [EmployeeName] nvarchar(120) NOT NULL,
                    [EmployeeDepartment] nvarchar(80) NOT NULL CONSTRAINT [DF_Missions_EmployeeDept] DEFAULT(N''),
                    [Location] nvarchar(240) NOT NULL,
                    [ScheduledAt] datetime2 NOT NULL,
                    [ClientName] nvarchar(120) NOT NULL CONSTRAINT [DF_Missions_ClientName] DEFAULT(N''),
                    [ClientContact] nvarchar(200) NOT NULL,
                    [Brief] nvarchar(2000) NOT NULL CONSTRAINT [DF_Missions_Brief] DEFAULT(N''),
                    [Status] nvarchar(32) NOT NULL,
                    [CreatedById] uniqueidentifier NOT NULL,
                    [CreatedByName] nvarchar(120) NOT NULL CONSTRAINT [DF_Missions_CreatedByName] DEFAULT(N''),
                    [CreatedAtUtc] datetime2 NOT NULL CONSTRAINT [DF_Missions_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
                    CONSTRAINT [PK_Missions] PRIMARY KEY ([Id])
                );
                CREATE INDEX [IX_Missions_EmployeeId] ON [dbo].[Missions]([EmployeeId]);
                CREATE INDEX [IX_Missions_ScheduledAt] ON [dbo].[Missions]([ScheduledAt]);
                CREATE INDEX [IX_Missions_Status] ON [dbo].[Missions]([Status]);
                CREATE INDEX [IX_Missions_ProjectId] ON [dbo].[Missions]([ProjectId]);
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF OBJECT_ID(N'[dbo].[MissionFiles]', N'U') IS NULL
            BEGIN
                CREATE TABLE [dbo].[MissionFiles](
                    [Id] uniqueidentifier NOT NULL,
                    [MissionId] uniqueidentifier NOT NULL,
                    [FileName] nvarchar(260) NOT NULL,
                    [StoredFileName] nvarchar(260) NOT NULL,
                    [ContentType] nvarchar(120) NOT NULL,
                    [SizeBytes] bigint NOT NULL,
                    [UploadedAtUtc] datetime2 NOT NULL CONSTRAINT [DF_MissionFiles_UploadedAtUtc] DEFAULT (SYSUTCDATETIME()),
                    CONSTRAINT [PK_MissionFiles] PRIMARY KEY ([Id]),
                    CONSTRAINT [FK_MissionFiles_Missions_MissionId] FOREIGN KEY ([MissionId]) REFERENCES [dbo].[Missions]([Id]) ON DELETE CASCADE
                );
                CREATE INDEX [IX_MissionFiles_MissionId] ON [dbo].[MissionFiles]([MissionId]);
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF OBJECT_ID(N'[dbo].[MissionTasks]', N'U') IS NULL
            BEGIN
                CREATE TABLE [dbo].[MissionTasks](
                    [Id] uniqueidentifier NOT NULL,
                    [MissionId] uniqueidentifier NOT NULL,
                    [Title] nvarchar(240) NOT NULL,
                    [IsCompleted] bit NOT NULL CONSTRAINT [DF_MissionTasks_IsCompleted] DEFAULT(0),
                    [AddedByUserId] uniqueidentifier NOT NULL,
                    [AddedByName] nvarchar(120) NOT NULL CONSTRAINT [DF_MissionTasks_AddedByName] DEFAULT(N''),
                    [CreatedAtUtc] datetime2 NOT NULL CONSTRAINT [DF_MissionTasks_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
                    [CompletedAtUtc] datetime2 NULL,
                    CONSTRAINT [PK_MissionTasks] PRIMARY KEY ([Id]),
                    CONSTRAINT [FK_MissionTasks_Missions_MissionId] FOREIGN KEY ([MissionId]) REFERENCES [dbo].[Missions]([Id]) ON DELETE CASCADE
                );
                CREATE INDEX [IX_MissionTasks_MissionId] ON [dbo].[MissionTasks]([MissionId]);
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF OBJECT_ID(N'[dbo].[MissionNotes]', N'U') IS NULL
            BEGIN
                CREATE TABLE [dbo].[MissionNotes](
                    [Id] uniqueidentifier NOT NULL,
                    [MissionId] uniqueidentifier NOT NULL,
                    [Content] nvarchar(2000) NOT NULL,
                    [AuthorId] uniqueidentifier NOT NULL,
                    [AuthorName] nvarchar(120) NOT NULL CONSTRAINT [DF_MissionNotes_AuthorName] DEFAULT(N''),
                    [CreatedAtUtc] datetime2 NOT NULL CONSTRAINT [DF_MissionNotes_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
                    CONSTRAINT [PK_MissionNotes] PRIMARY KEY ([Id]),
                    CONSTRAINT [FK_MissionNotes_Missions_MissionId] FOREIGN KEY ([MissionId]) REFERENCES [dbo].[Missions]([Id]) ON DELETE CASCADE
                );
                CREATE INDEX [IX_MissionNotes_MissionId] ON [dbo].[MissionNotes]([MissionId]);
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF OBJECT_ID(N'[dbo].[Notifications]', N'U') IS NULL
            BEGIN
                CREATE TABLE [dbo].[Notifications](
                    [Id] uniqueidentifier NOT NULL,
                    [UserId] uniqueidentifier NOT NULL,
                    [Type] nvarchar(48) NOT NULL,
                    [Title] nvarchar(200) NOT NULL,
                    [Message] nvarchar(600) NOT NULL,
                    [EntityType] nvarchar(48) NOT NULL,
                    [EntityId] uniqueidentifier NOT NULL,
                    [RelatedProjectId] uniqueidentifier NULL,
                    [ItemTitle] nvarchar(200) NOT NULL CONSTRAINT [DF_Notifications_ItemTitle] DEFAULT(N''),
                    [ContextName] nvarchar(200) NOT NULL CONSTRAINT [DF_Notifications_ContextName] DEFAULT(N''),
                    [CreatedByName] nvarchar(120) NOT NULL CONSTRAINT [DF_Notifications_CreatedByName] DEFAULT(N''),
                    [IsRead] bit NOT NULL CONSTRAINT [DF_Notifications_IsRead] DEFAULT(0),
                    [ReadAtUtc] datetime2 NULL,
                    [CreatedAtUtc] datetime2 NOT NULL CONSTRAINT [DF_Notifications_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
                    CONSTRAINT [PK_Notifications] PRIMARY KEY ([Id])
                );
                CREATE INDEX [IX_Notifications_UserId_IsRead_CreatedAtUtc] ON [dbo].[Notifications]([UserId], [IsRead], [CreatedAtUtc]);
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF OBJECT_ID(N'[dbo].[TaskDailyReports]', N'U') IS NULL
            BEGIN
                CREATE TABLE [dbo].[TaskDailyReports](
                    [Id] uniqueidentifier NOT NULL,
                    [TaskId] uniqueidentifier NOT NULL,
                    [UserId] uniqueidentifier NOT NULL,
                    [UserName] nvarchar(120) NOT NULL CONSTRAINT [DF_TaskDailyReports_UserName] DEFAULT(N''),
                    [ReportDate] date NOT NULL,
                    [CompletionPercent] int NOT NULL CONSTRAINT [DF_TaskDailyReports_CompletionPercent] DEFAULT(0),
                    [Summary] nvarchar(1000) NOT NULL CONSTRAINT [DF_TaskDailyReports_Summary] DEFAULT(N''),
                    [CreatedAtUtc] datetime2 NOT NULL CONSTRAINT [DF_TaskDailyReports_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
                    CONSTRAINT [PK_TaskDailyReports] PRIMARY KEY ([Id]),
                    CONSTRAINT [FK_TaskDailyReports_ProjectTasks_TaskId] FOREIGN KEY ([TaskId]) REFERENCES [dbo].[ProjectTasks]([Id]) ON DELETE CASCADE
                );
                CREATE INDEX [IX_TaskDailyReports_TaskId] ON [dbo].[TaskDailyReports]([TaskId]);
                CREATE INDEX [IX_TaskDailyReports_TaskId_UserId_ReportDate] ON [dbo].[TaskDailyReports]([TaskId], [UserId], [ReportDate]);
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF OBJECT_ID(N'[dbo].[TaskComments]', N'U') IS NULL
            BEGIN
                CREATE TABLE [dbo].[TaskComments](
                    [Id] uniqueidentifier NOT NULL,
                    [TaskId] uniqueidentifier NOT NULL,
                    [AuthorId] uniqueidentifier NOT NULL,
                    [AuthorName] nvarchar(120) NOT NULL CONSTRAINT [DF_TaskComments_AuthorName] DEFAULT(N''),
                    [Priority] nvarchar(32) NOT NULL CONSTRAINT [DF_TaskComments_Priority] DEFAULT(N'Normal'),
                    [Content] nvarchar(1000) NOT NULL CONSTRAINT [DF_TaskComments_Content] DEFAULT(N''),
                    [CreatedAtUtc] datetime2 NOT NULL CONSTRAINT [DF_TaskComments_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
                    CONSTRAINT [PK_TaskComments] PRIMARY KEY ([Id]),
                    CONSTRAINT [FK_TaskComments_ProjectTasks_TaskId] FOREIGN KEY ([TaskId]) REFERENCES [dbo].[ProjectTasks]([Id]) ON DELETE CASCADE
                );
                CREATE INDEX [IX_TaskComments_TaskId] ON [dbo].[TaskComments]([TaskId]);
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF COL_LENGTH('TaskDailyReports', 'IsApproved') IS NULL
            BEGIN
                ALTER TABLE [TaskDailyReports] ADD [IsApproved] bit NOT NULL CONSTRAINT [DF_TaskDailyReports_IsApproved] DEFAULT(0);
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF COL_LENGTH('TaskDailyReports', 'ApprovedById') IS NULL
            BEGIN
                ALTER TABLE [TaskDailyReports] ADD [ApprovedById] uniqueidentifier NULL;
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF COL_LENGTH('TaskDailyReports', 'ApprovedByName') IS NULL
            BEGIN
                ALTER TABLE [TaskDailyReports] ADD [ApprovedByName] nvarchar(120) NOT NULL CONSTRAINT [DF_TaskDailyReports_ApprovedByName] DEFAULT(N'');
            END
            """);

        await db.Database.ExecuteSqlRawAsync(
            """
            IF COL_LENGTH('TaskDailyReports', 'ApprovedAtUtc') IS NULL
            BEGIN
                ALTER TABLE [TaskDailyReports] ADD [ApprovedAtUtc] datetime2 NULL;
            END
            """);
    }

    private static List<UserAccount> CreateSeedUsers(PasswordHasher hasher)
    {
        DateTime seededAt = DateTime.UtcNow;

        return
        [
            new UserAccount
            {
                Id = Guid.NewGuid(),
                Username = "admin",
                FullName = "سارة المنصور",
                Role = UserRoles.Management,
                JobTitle = JobTitles.Engineer,
                Department = "الإدارة العليا",
                PasswordHash = hasher.Hash("Admin@1234"),
                IsActive = true,
                CreatedAtUtc = seededAt
            },
            new UserAccount
            {
                Id = Guid.NewGuid(),
                Username = "manager.ops",
                FullName = "خالد العتيبي",
                Role = UserRoles.Management,
                JobTitle = JobTitles.Engineer,
                Department = "إدارة العمليات",
                PasswordHash = hasher.Hash("Manager@1234"),
                IsActive = true,
                CreatedAtUtc = seededAt
            },
            new UserAccount
            {
                Id = Guid.NewGuid(),
                Username = "ahmed.ali",
                FullName = "أحمد علي",
                Role = UserRoles.Employee,
                JobTitle = JobTitles.Technician,
                Department = "المبيعات",
                PasswordHash = hasher.Hash("Emp@1234"),
                IsActive = true,
                CreatedAtUtc = seededAt
            },
            new UserAccount
            {
                Id = Guid.NewGuid(),
                Username = "mona.hassan",
                FullName = "منى حسن",
                Role = UserRoles.Employee,
                JobTitle = JobTitles.Assistant,
                Department = "خدمة العملاء",
                PasswordHash = hasher.Hash("Emp@1234"),
                IsActive = true,
                CreatedAtUtc = seededAt
            }
        ];
    }

    private static List<ProjectRecord> CreateSeedProjects(IReadOnlyList<UserAccount> users)
    {
        DateTime today = DateTime.UtcNow.Date;

        UserAccount admin =
            users.First(u => string.Equals(u.Username, "admin", StringComparison.OrdinalIgnoreCase));

        UserAccount opsManager =
            users.First(u => string.Equals(u.Username, "manager.ops", StringComparison.OrdinalIgnoreCase));

        ProjectEmployeeRecord Member(string username)
        {
            UserAccount user = users.First(u =>
                string.Equals(u.Username, username, StringComparison.OrdinalIgnoreCase));

            return new ProjectEmployeeRecord
            {
                UserId = user.Id,
                FullName = user.FullName,
                Department = user.Department
            };
        }

        ProjectTaskRecord Task(
            ProjectEmployeeRecord employee,
            string title,
            string description,
            string status,
            DateTime createdAtUtc,
            DateTime? startDate = null,
            DateTime? deliveryDate = null) =>
            new()
            {
                Id = Guid.NewGuid(),
                Title = title,
                Description = description,
                Status = status,
                EmployeeId = employee.UserId,
                EmployeeName = employee.FullName,
                StartDate = startDate ?? createdAtUtc.Date,
                DeliveryDate = deliveryDate ?? createdAtUtc.Date.AddDays(7),
                CreatedAtUtc = createdAtUtc,
                Assignees =
                [
                    new ProjectTaskEmployeeRecord
                    {
                        UserId = employee.UserId,
                        FullName = employee.FullName,
                        Department = employee.Department,
                        AddedAtUtc = createdAtUtc
                    }
                ]
            };

        ProjectEmployeeRecord ahmed = Member("ahmed.ali");
        ProjectEmployeeRecord mona = Member("mona.hassan");

        return
        [
            new ProjectRecord
            {
                Id = Guid.NewGuid(),
                Name = "تطوير بوابة الموظفين",
                Location = "المقر الرئيسي - الرياض",
                Description = "بناء تجربة موحدة للموظفين تشمل الملف الشخصي ومتابعة المهام والمشاريع.",
                Status = ProjectStatuses.InProgress,
                Department = "الإدارة العليا",
                StartDate = today.AddDays(-21),
                DeliveryDate = today.AddDays(30),
                CreatedById = admin.Id,
                CreatedByName = admin.FullName,
                CreatedAtUtc = DateTime.UtcNow.AddDays(-21),
                Employees =
                [
                    Clone(ahmed, DateTime.UtcNow.AddDays(-21)),
                    Clone(mona, DateTime.UtcNow.AddDays(-20))
                ],
                Tasks =
                [
                    Task(
                        new ProjectEmployeeRecord { UserId = ahmed.UserId, FullName = ahmed.FullName },
                        "تصميم واجهة تسجيل الدخول",
                        "إعداد واجهة الدخول والبوابات.",
                        TaskStatuses.InProgress,
                        DateTime.UtcNow.AddDays(-18)),
                    Task(
                        new ProjectEmployeeRecord { UserId = mona.UserId, FullName = mona.FullName },
                        "كتابة دليل استخدام البوابة",
                        "توثيق خطوات الاستخدام للموظفين.",
                        TaskStatuses.Todo,
                        DateTime.UtcNow.AddDays(-14))
                ]
            },
            new ProjectRecord
            {
                Id = Guid.NewGuid(),
                Name = "أتمتة تقارير العمليات الشهرية",
                Location = "فرع جدة",
                Description = "تحويل تقارير العمليات اليدوية إلى تقارير آلية تُرسل نهاية كل شهر.",
                Status = ProjectStatuses.New,
                Department = "إدارة العمليات",
                StartDate = today.AddDays(7),
                DeliveryDate = today.AddDays(60),
                CreatedById = opsManager.Id,
                CreatedByName = opsManager.FullName,
                CreatedAtUtc = DateTime.UtcNow.AddDays(-3),
                Employees = [Clone(ahmed, DateTime.UtcNow.AddDays(-3))],
                Tasks =
                [
                    Task(
                        new ProjectEmployeeRecord { UserId = ahmed.UserId, FullName = ahmed.FullName },
                        "تحديد مؤشرات التقرير الشهري",
                        "الاتفاق على المؤشرات المطلوبة في التقرير.",
                        TaskStatuses.Todo,
                        DateTime.UtcNow.AddDays(-2))
                ]
            },
            new ProjectRecord
            {
                Id = Guid.NewGuid(),
                Name = "لوحة مؤشرات خدمة العملاء",
                Location = "فرع الدمام",
                Description = "لوحة متابعة لمؤشرات رضا العملاء وزمن الاستجابة.",
                Status = ProjectStatuses.Completed,
                Department = "خدمة العملاء",
                StartDate = today.AddDays(-75),
                DeliveryDate = today.AddDays(-10),
                CreatedById = admin.Id,
                CreatedByName = admin.FullName,
                CreatedAtUtc = DateTime.UtcNow.AddDays(-75),
                Employees = [Clone(mona, DateTime.UtcNow.AddDays(-75))],
                Tasks =
                [
                    Task(
                        new ProjectEmployeeRecord { UserId = mona.UserId, FullName = mona.FullName },
                        "مراجعة مؤشرات رضا العملاء",
                        "التحقق من دقة البيانات قبل الإطلاق.",
                        TaskStatuses.Done,
                        DateTime.UtcNow.AddDays(-30))
                ]
            }
        ];
    }

    private static ProjectEmployeeRecord Clone(ProjectEmployeeRecord source, DateTime addedAtUtc) =>
        new()
        {
            UserId = source.UserId,
            FullName = source.FullName,
            Department = source.Department,
            AddedAtUtc = addedAtUtc
        };

    private static List<MissionRecord> CreateSeedMissions(
        IReadOnlyList<UserAccount> users,
        IReadOnlyList<ProjectRecord> projects)
    {
        UserAccount admin = users.First(u => u.Role == UserRoles.Management);
        UserAccount? ahmed = users.FirstOrDefault(u => u.Username == "ahmed.ali") ?? users.FirstOrDefault(u => u.Role == UserRoles.Employee);
        UserAccount? mona = users.FirstOrDefault(u => u.Username == "mona.hassan") ?? ahmed;
        if (ahmed is null || mona is null)
        {
            return [];
        }

        ProjectRecord? p1 = projects.FirstOrDefault();
        ProjectRecord? p2 = projects.Skip(1).FirstOrDefault() ?? p1;
        ProjectRecord? p3 = projects.Skip(2).FirstOrDefault() ?? p1;
        DateTime now = DateTime.UtcNow;

        return
        [
            new MissionRecord
            {
                Id = Guid.NewGuid(),
                ProjectId = p3?.Id,
                ProjectName = p3?.Name ?? "لوحة مؤشرات خدمة العملاء",
                Title = "اجتماع تسليم وتشغيل لوحة مؤشرات خدمة العملاء",
                EmployeeId = mona.Id,
                EmployeeName = mona.FullName,
                EmployeeDepartment = mona.Department,
                Location = p3?.Location ?? "فرع الدمام - المنطقة الشرقية",
                ScheduledAt = now.Date.AddDays(-12).AddHours(10),
                ClientName = "م. طارق الشهري",
                ClientContact = "0551234890 | tareq@client-sa.com",
                Brief = "تم تسليم لوحة المؤشرات للعميل، ومراجعة تقارير سرعة الاستجابة واعتماد محضر الاستلام المبدئي.",
                Status = MissionStatuses.Completed,
                CreatedById = admin.Id,
                CreatedByName = admin.FullName,
                CreatedAtUtc = now.AddDays(-14)
            },
            new MissionRecord
            {
                Id = Guid.NewGuid(),
                ProjectId = p1?.Id,
                ProjectName = p1?.Name ?? "تطوير بوابة الموظفين",
                Title = "معاينة فنية وربط شبكة الدخول بمقر العميل",
                EmployeeId = ahmed.Id,
                EmployeeName = ahmed.FullName,
                EmployeeDepartment = ahmed.Department,
                Location = p1?.Location ?? "المقر الرئيسي - الرياض",
                ScheduledAt = now.Date.AddDays(-5).AddHours(11).AddMinutes(30),
                ClientName = "أ. خالد العتيبي",
                ClientContact = "0509876543 (واتساب + اتصال)",
                Brief = "فحص متطلبات الصلاحيات لدى فريق الموارد البشرية وتسجيل الملاحظات الفنية لتصميم شاشة الموظفين.",
                Status = MissionStatuses.Completed,
                CreatedById = admin.Id,
                CreatedByName = admin.FullName,
                CreatedAtUtc = now.AddDays(-7)
            },
            new MissionRecord
            {
                Id = Guid.NewGuid(),
                ProjectId = p2?.Id,
                ProjectName = p2?.Name ?? "أتمتة تقارير العمليات الشهرية",
                Title = "زيارة جمع عينات التقارير الدورية بفرع جدة",
                EmployeeId = ahmed.Id,
                EmployeeName = ahmed.FullName,
                EmployeeDepartment = ahmed.Department,
                Location = p2?.Location ?? "فرع جدة - طريق الملك",
                ScheduledAt = now.Date.AddDays(2).AddHours(9).AddMinutes(30),
                ClientName = "م. ريم الحربي",
                ClientContact = "0543217788 | reem.h@ops-client.com",
                Brief = "استلام نماذج إكسل التشغيل الشهرية والاتفاق على مواعيد الإرسال الآلي وربط مؤشرات الأداء.",
                Status = MissionStatuses.Scheduled,
                CreatedById = admin.Id,
                CreatedByName = admin.FullName,
                CreatedAtUtc = now.AddDays(-1)
            }
        ];
    }
}
