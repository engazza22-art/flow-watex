using System.Security.Claims;
using Flow.Api.Models;
using Flow.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Flow.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public sealed class ProjectsController(ProjectStore projectStore, UserStore userStore) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetAll()
    {
        IReadOnlyList<Project> projects = await projectStore.GetAllAsync();

        if (User.IsInRole(UserRoles.Management))
        {
            return Ok(projects.Select(ProjectDto.FromProject));
        }

        // Employees only see projects they belong to, and only the tasks
        // assigned to them (never their colleagues' tasks).
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
        {
            return Unauthorized();
        }

        return Ok(projects
            .Where(project => project.Employees.Any(employee => employee.Id == userId))
            .Select(project => ProjectDto.FromProject(ForEmployee(project, userId))));
    }

    private static Project ForEmployee(Project project, Guid userId)
    {
        List<ProjectTask> tasks = project.Tasks
            .Where(task =>
                task.EmployeeId == userId ||
                task.Assignees.Any(assignee => assignee.Id == userId))
            .ToList();

        return new Project
        {
            Id = project.Id,
            Name = project.Name,
            Location = project.Location,
            Description = project.Description,
            Status = project.Status,
            Department = project.Department,
            StartDate = project.StartDate,
            DeliveryDate = project.DeliveryDate,
            Employees = project.Employees,
            Tasks = tasks,
            CreatedById = project.CreatedById,
            CreatedByName = project.CreatedByName,
            CreatedAtUtc = project.CreatedAtUtc
        };
    }

    [HttpPost]
    [Authorize(Roles = UserRoles.Management)]
    public async Task<IActionResult> Create([FromBody] CreateProjectRequest request)
    {
        if (!ProjectStatuses.IsValid(request.Status))
        {
            return BadRequest(new
            {
                code = "INVALID_PROJECT_STATUS",
                message = "Status must be New, InProgress, Completed, or OnHold."
            });
        }

        if (request.StartDate.HasValue &&
            request.DeliveryDate.HasValue &&
            request.DeliveryDate.Value < request.StartDate.Value)
        {
            return BadRequest(new
            {
                code = "INVALID_DATE_RANGE",
                message = "Delivery date cannot be earlier than start date."
            });
        }

        IReadOnlyList<UserAccount> allUsers = await userStore.GetAllAsync();
        var requestedEmployees = request.EmployeeIds.ToHashSet();
        List<ProjectMember> employees = allUsers
            .Where(u =>
                requestedEmployees.Contains(u.Id) &&
                u.Role == UserRoles.Employee &&
                u.IsActive)
            .Select(u => new ProjectMember(u.Id, u.FullName, u.Department))
            .ToList();

        Guid createdById = Guid.Empty;
        if (Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid callerId))
        {
            createdById = callerId;
        }

        string createdByName =
            User.FindFirstValue("full_name") ??
            User.FindFirstValue(ClaimTypes.Name) ??
            string.Empty;

        string department = User.FindFirstValue("department") ?? string.Empty;

        (Project? project, string? error) = await projectStore.CreateAsync(
            request,
            employees,
            createdById,
            createdByName,
            department);

        if (error == "INVALID_DATE_RANGE")
        {
            return BadRequest(new
            {
                code = error,
                message = "Delivery date cannot be earlier than start date."
            });
        }

        if (error == "TASK_EMPLOYEE_REQUIRED")
        {
            return BadRequest(new
            {
                code = "NO_VALID_EMPLOYEES",
                message = "Each task must have at least one assignee."
            });
        }

        if (error == "EMPLOYEE_NOT_IN_PROJECT")
        {
            return BadRequest(new
            {
                code = error,
                message = "One or more selected task employees are not assigned to this project."
            });
        }

        if (project is null)
        {
            return BadRequest(new
            {
                code = "PROJECT_CREATE_FAILED",
                message = "Could not create the project."
            });
        }

        ProjectDto dto = ProjectDto.FromProject(project);
        return CreatedAtAction(nameof(GetAll), new { id = dto.Id }, dto);
    }

    [HttpPost("{id:guid}/employees")]
    [Authorize(Roles = UserRoles.Management)]
    public async Task<IActionResult> AddEmployees(
        Guid id,
        [FromBody] AddProjectEmployeesRequest request)
    {
        IReadOnlyList<UserAccount> allUsers = await userStore.GetAllAsync();
        HashSet<Guid> requestedIds = request.EmployeeIds.ToHashSet();

        List<ProjectMember> employees = allUsers
            .Where(u =>
                requestedIds.Contains(u.Id) &&
                u.Role == UserRoles.Employee &&
                u.IsActive)
            .Select(u => new ProjectMember(u.Id, u.FullName, u.Department))
            .ToList();

        if (employees.Count == 0)
        {
            return BadRequest(new
            {
                code = "NO_VALID_EMPLOYEES",
                message = "Select at least one active employee account."
            });
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        (Project? project, string? error) = await projectStore.AddEmployeesAsync(
            id,
            employees,
            actorId,
            actorUsername);

        if (error == "PROJECT_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Project not found." });
        }

        if (error == "EMPLOYEES_ALREADY_ASSIGNED")
        {
            return Conflict(new
            {
                code = error,
                message = "All selected employees are already assigned to this project."
            });
        }

        if (project is null)
        {
            return BadRequest(new
            {
                code = "EMPLOYEES_ADD_FAILED",
                message = "Could not add the employees to the project."
            });
        }

        return Ok(ProjectDto.FromProject(project));
    }

    [HttpPost("{id:guid}/tasks")]
    [Authorize(Roles = UserRoles.Management)]
    public async Task<IActionResult> CreateTask(Guid id, [FromBody] CreateTaskRequest request)
    {
        // Newly assigned tasks always start as pending; the assignee moves them
        // to InProgress when they open the task.
        request.Status = TaskStatuses.Todo;

        if (!TaskStatuses.IsValid(request.Status))
        {
            return BadRequest(new
            {
                code = "INVALID_TASK_STATUS",
                message = "Task status must be Todo, InProgress, or Done."
            });
        }

        if (request.StartDate.HasValue &&
            request.DeliveryDate.HasValue &&
            request.DeliveryDate.Value < request.StartDate.Value)
        {
            return BadRequest(new
            {
                code = "INVALID_DATE_RANGE",
                message = "Delivery date cannot be earlier than start date."
            });
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        (ProjectTask? task, string? error) = await projectStore.AddTaskAsync(id, request, actorId, actorUsername);

        if (error == "PROJECT_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Project not found." });
        }

        if (error == "NO_VALID_EMPLOYEES")
        {
            return BadRequest(new
            {
                code = error,
                message = "Select at least one employee assigned to this project."
            });
        }

        if (error == "EMPLOYEE_NOT_IN_PROJECT")
        {
            return BadRequest(new
            {
                code = error,
                message = "One or more selected employees are not assigned to this project."
            });
        }

        if (task is null)
        {
            return BadRequest(new
            {
                code = "TASK_CREATE_FAILED",
                message = "Could not create the task."
            });
        }

        return CreatedAtAction(nameof(GetAll), new { id = task.Id }, ProjectTaskDto.FromTask(task));
    }

    [HttpPost("{id:guid}/tasks/{taskId:guid}/start")]
    [Authorize]
    public async Task<IActionResult> StartTask(Guid id, Guid taskId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
        {
            return Unauthorized();
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        (ProjectTask? task, string? error) =
            await projectStore.StartTaskAsync(id, taskId, userId, actorId, actorUsername);

        if (error == "PROJECT_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Project not found." });
        }

        if (error == "TASK_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Task not found." });
        }

        if (error == "TASK_NOT_ASSIGNED")
        {
            return Forbid();
        }

        if (task is null)
        {
            return BadRequest(new
            {
                code = "TASK_START_FAILED",
                message = "Could not open the task."
            });
        }

        return Ok(ProjectTaskDto.FromTask(task));
    }

    [HttpPost("{id:guid}/tasks/{taskId:guid}/reports")]
    [Authorize]
    public async Task<IActionResult> AddTaskDailyReport(
        Guid id,
        Guid taskId,
        [FromBody] CreateTaskDailyReportRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
        {
            return Unauthorized();
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        string actorName = string.IsNullOrWhiteSpace(actorUsername)
            ? (User.FindFirstValue("full_name") ?? "Employee")
            : actorUsername;

        (ProjectTask? task, string? error) = await projectStore.AddTaskDailyReportAsync(
            id,
            taskId,
            userId,
            actorName,
            request,
            actorId,
            actorUsername);

        if (error == "PROJECT_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Project not found." });
        }

        if (error == "TASK_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Task not found." });
        }

        if (error == "TASK_NOT_ASSIGNED")
        {
            return Forbid();
        }

        if (error == "INVALID_REPORT_SUMMARY")
        {
            return BadRequest(new
            {
                code = error,
                message = "Report summary is required."
            });
        }

        if (task is null)
        {
            return BadRequest(new
            {
                code = "TASK_REPORT_CREATE_FAILED",
                message = "Could not save the daily report."
            });
        }

        return Ok(ProjectTaskDto.FromTask(task));
    }

    [HttpPatch("{id:guid}/tasks/{taskId:guid}/status")]
    [Authorize(Roles = UserRoles.Management)]
    public async Task<IActionResult> UpdateTaskStatus(
        Guid id,
        Guid taskId,
        [FromBody] UpdateTaskStatusRequest request)
    {
        if (!TaskStatuses.IsValid(request.Status))
        {
            return BadRequest(new
            {
                code = "INVALID_TASK_STATUS",
                message = "Task status must be Todo, InProgress, or Done."
            });
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        (ProjectTask? task, string? error) =
            await projectStore.UpdateTaskStatusAsync(id, taskId, request.Status, actorId, actorUsername);

        if (error == "PROJECT_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Project not found." });
        }

        if (error == "TASK_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Task not found." });
        }

        if (task is null)
        {
            return BadRequest(new
            {
                code = "TASK_UPDATE_FAILED",
                message = "Could not update the task."
            });
        }

        return Ok(ProjectTaskDto.FromTask(task));
    }

    private (Guid? ActorId, string ActorName) CurrentActor()
    {
        Guid? actorId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid parsed)
            ? parsed
            : null;

        string username =
            User.FindFirstValue(ClaimTypes.Name) ??
            User.FindFirstValue("full_name") ??
            string.Empty;

        return (actorId, username);
    }
}
