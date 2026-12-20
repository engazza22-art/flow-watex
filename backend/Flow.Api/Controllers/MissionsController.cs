using System.Globalization;
using System.Security.Claims;
using Flow.Api.Models;
using Flow.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Flow.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public sealed class MissionsController(MissionStore missionStore) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetAll()
    {
        IReadOnlyList<MissionDto> all = await missionStore.GetAllAsync();
        if (User.IsInRole(UserRoles.Management))
        {
            return Ok(all);
        }

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
        {
            return Unauthorized();
        }

        // Employees see only the active/required missions assigned to them.
        return Ok(all
            .Where(m =>
                m.EmployeeId == userId &&
                (string.Equals(m.Status, MissionStatuses.Scheduled, StringComparison.OrdinalIgnoreCase) ||
                 string.Equals(m.Status, MissionStatuses.InProgress, StringComparison.OrdinalIgnoreCase)))
            .ToList());
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> GetById(Guid id)
    {
        MissionDto? mission = await missionStore.GetByIdAsync(id);
        if (mission is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        if (!User.IsInRole(UserRoles.Management))
        {
            if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) ||
                mission.EmployeeId != userId)
            {
                return Forbid();
            }
        }

        return Ok(mission);
    }

    [HttpPost]
    [Authorize(Roles = UserRoles.Management)]
    [RequestSizeLimit(104_857_600)]
    public async Task<IActionResult> Create(
        [FromForm] Guid employeeId,
        [FromForm] Guid? projectId,
        [FromForm] string? projectName,
        [FromForm] string? title,
        [FromForm] string location,
        [FromForm] string scheduledAt,
        [FromForm] string? clientName,
        [FromForm] string clientContact,
        [FromForm] string? brief,
        [FromForm] string? status,
        [FromForm] List<IFormFile>? files)
    {
        if (employeeId == Guid.Empty)
        {
            return BadRequest(new { code = "NO_VALID_EMPLOYEES", message = "Select the employee assigned to this mission." });
        }

        if (string.IsNullOrWhiteSpace(location))
        {
            return BadRequest(new { code = "MISSION_LOCATION_REQUIRED", message = "Mission location is required." });
        }

        if (string.IsNullOrWhiteSpace(clientContact))
        {
            return BadRequest(new { code = "CLIENT_CONTACT_REQUIRED", message = "Client contact method is required." });
        }

        if (!DateTime.TryParse(scheduledAt, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out DateTime parsedTime) &&
            !DateTime.TryParse(scheduledAt, CultureInfo.CurrentCulture, DateTimeStyles.None, out parsedTime))
        {
            return BadRequest(new { code = "INVALID_MISSION_TIME", message = "Invalid mission date and time." });
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        string fullName = User.FindFirstValue("full_name") ?? actorUsername;

        (MissionDto? created, string? error) = await missionStore.CreateAsync(
            employeeId,
            projectId,
            projectName,
            title,
            location,
            parsedTime,
            clientName,
            clientContact,
            brief,
            status,
            files ?? [],
            actorId ?? Guid.Empty,
            fullName,
            actorUsername);

        if (error == "EMPLOYEE_NOT_FOUND")
        {
            return BadRequest(new { code = error, message = "Selected active employee was not found." });
        }

        if (error == "PROJECT_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Selected project was not found." });
        }

        if (error == "FILE_TOO_LARGE")
        {
            return BadRequest(new { code = error, message = "Each uploaded file must be 25 MB or smaller." });
        }

        if (error == "UNSUPPORTED_FILE_TYPE")
        {
            return BadRequest(new { code = error, message = "Executable/script files are not allowed." });
        }

        if (created is null)
        {
            return BadRequest(new { code = "MISSION_CREATE_FAILED", message = "Could not create the mission." });
        }

        return CreatedAtAction(nameof(GetAll), new { id = created.Id }, created);
    }

    [HttpPost("{id:guid}/files")]
    [RequestSizeLimit(104_857_600)]
    public async Task<IActionResult> AddFiles(Guid id, [FromForm] List<IFormFile>? files)
    {
        MissionDto? existing = await missionStore.GetByIdAsync(id);
        if (existing is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        if (!User.IsInRole(UserRoles.Management))
        {
            if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) ||
                existing.EmployeeId != userId)
            {
                return Forbid();
            }
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        (MissionDto? updated, string? error) = await missionStore.AddFilesAsync(
            id, files ?? [], actorId, actorUsername);

        if (error == "MISSION_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Mission not found." });
        }

        if (error is "NO_FILES_PROVIDED" or "FILE_TOO_LARGE" or "UNSUPPORTED_FILE_TYPE")
        {
            return BadRequest(new { code = error, message = error });
        }

        if (updated is null)
        {
            return BadRequest(new { code = "MISSION_FILE_UPLOAD_FAILED", message = "Could not attach project files." });
        }

        return Ok(updated);
    }

    [HttpGet("{id:guid}/files/{fileId:guid}")]
    public async Task<IActionResult> DownloadFile(Guid id, Guid fileId)
    {
        MissionDto? mission = await missionStore.GetByIdAsync(id);
        if (mission is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        if (!User.IsInRole(UserRoles.Management))
        {
            if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) ||
                mission.EmployeeId != userId)
            {
                return Forbid();
            }
        }

        (string? fullPath, MissionFileMeta? meta) = await GetFileMetaAsync(id, fileId);
        if (fullPath is null || meta is null)
        {
            return NotFound(new { code = "FILE_NOT_FOUND", message = "Attached file was not found." });
        }

        FileStream stream = System.IO.File.OpenRead(fullPath);
        return File(stream, meta.ContentType, meta.FileName);
    }

    [HttpPatch("{id:guid}/status")]
    public async Task<IActionResult> UpdateStatus(Guid id, [FromBody] UpdateMissionStatusRequest request)
    {
        if (!MissionStatuses.IsValid(request.Status))
        {
            return BadRequest(new { code = "INVALID_MISSION_STATUS", message = "Invalid mission status." });
        }

        MissionDto? existing = await missionStore.GetByIdAsync(id);
        if (existing is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        string normalized = MissionStatuses.Normalize(request.Status);
        if (!User.IsInRole(UserRoles.Management))
        {
            if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) ||
                existing.EmployeeId != userId)
            {
                return Forbid();
            }
            if (normalized is not (MissionStatuses.InProgress or MissionStatuses.Completed))
            {
                return Forbid();
            }
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        (MissionDto? updated, string? error) = await missionStore.UpdateStatusAsync(
            id, normalized, actorId, actorUsername);

        if (error == "MISSION_NOT_FOUND" || updated is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        return Ok(updated);
    }

    [HttpPost("{id:guid}/tasks")]
    public async Task<IActionResult> AddTask(Guid id, [FromBody] AddMissionTaskRequest request)
    {
        MissionDto? existing = await missionStore.GetByIdAsync(id);
        if (existing is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        if (!User.IsInRole(UserRoles.Management))
        {
            if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) ||
                existing.EmployeeId != userId)
            {
                return Forbid();
            }
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        string fullName = User.FindFirstValue("full_name") ?? actorUsername;

        (MissionDto? updated, string? error) = await missionStore.AddTaskAsync(
            id, request.Title, actorId ?? Guid.Empty, fullName, actorUsername);

        if (error == "MISSION_TASK_TITLE_REQUIRED")
        {
            return BadRequest(new { code = error, message = "Task title is required." });
        }

        if (error == "MISSION_NOT_FOUND" || updated is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        return Ok(updated);
    }

    [HttpPatch("{id:guid}/tasks/{taskId:guid}")]
    public async Task<IActionResult> ToggleTask(
        Guid id,
        Guid taskId,
        [FromBody] ToggleMissionTaskRequest request)
    {
        MissionDto? existing = await missionStore.GetByIdAsync(id);
        if (existing is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        if (!User.IsInRole(UserRoles.Management))
        {
            if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) ||
                existing.EmployeeId != userId)
            {
                return Forbid();
            }
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        (MissionDto? updated, string? error) = await missionStore.ToggleTaskAsync(
            id, taskId, request.IsCompleted, actorId, actorUsername);

        if (error == "MISSION_NOT_FOUND")
        {
            return NotFound(new { code = error, message = "Mission not found." });
        }

        if (error == "MISSION_TASK_NOT_FOUND" || updated is null)
        {
            return NotFound(new { code = "MISSION_TASK_NOT_FOUND", message = "Mission task not found." });
        }

        return Ok(updated);
    }

    [HttpPatch("{id:guid}/brief")]
    public async Task<IActionResult> UpdateBrief(Guid id, [FromBody] UpdateMissionBriefRequest request)
    {
        MissionDto? existing = await missionStore.GetByIdAsync(id);
        if (existing is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        if (!User.IsInRole(UserRoles.Management))
        {
            if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) ||
                existing.EmployeeId != userId)
            {
                return Forbid();
            }
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        (MissionDto? updated, string? error) = await missionStore.UpdateBriefAsync(
            id, request.Brief, actorId, actorUsername);

        if (error == "MISSION_NOT_FOUND" || updated is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        return Ok(updated);
    }

    [HttpPost("{id:guid}/notes")]
    public async Task<IActionResult> AddNote(Guid id, [FromBody] AddMissionNoteRequest request)
    {
        MissionDto? existing = await missionStore.GetByIdAsync(id);
        if (existing is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        if (!User.IsInRole(UserRoles.Management))
        {
            if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) ||
                existing.EmployeeId != userId)
            {
                return Forbid();
            }
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        string fullName = User.FindFirstValue("full_name") ?? actorUsername;

        (MissionDto? updated, string? error) = await missionStore.AddNoteAsync(
            id, request.Content, actorId ?? Guid.Empty, fullName, actorUsername);

        if (error == "MISSION_NOTE_REQUIRED")
        {
            return BadRequest(new { code = error, message = "Note content is required." });
        }

        if (error == "MISSION_NOT_FOUND" || updated is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        return Ok(updated);
    }

    [HttpPatch("{id:guid}/client-contact")]
    public async Task<IActionResult> UpdateClientContact(
        Guid id,
        [FromBody] UpdateMissionClientContactRequest request)
    {
        MissionDto? existing = await missionStore.GetByIdAsync(id);
        if (existing is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        if (!User.IsInRole(UserRoles.Management))
        {
            if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) ||
                existing.EmployeeId != userId)
            {
                return Forbid();
            }
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        (MissionDto? updated, string? error) = await missionStore.UpdateClientContactAsync(
            id, request.ClientName, request.ClientContact, actorId, actorUsername);

        if (error == "CLIENT_CONTACT_REQUIRED")
        {
            return BadRequest(new { code = error, message = "Client contact method is required." });
        }

        if (error == "MISSION_NOT_FOUND" || updated is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        return Ok(updated);
    }

    [HttpPost("{id:guid}/convert-to-project")]
    public async Task<IActionResult> ConvertToProject(Guid id)
    {
        MissionDto? existing = await missionStore.GetByIdAsync(id);
        if (existing is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        if (!User.IsInRole(UserRoles.Management))
        {
            if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) ||
                existing.EmployeeId != userId)
            {
                return Forbid();
            }
        }

        (Guid? actorId, string actorUsername) = CurrentActor();
        string fullName = User.FindFirstValue("full_name") ?? actorUsername;
        string department = User.FindFirstValue("department") ?? string.Empty;

        bool isManagement = User.IsInRole(UserRoles.Management);
        (ProjectDto? project, MissionDto? mission, string? error) = await missionStore.ConvertToProjectAsync(
            id, actorId, actorUsername, fullName, department, isManagement);

        if (error == "MISSION_ALREADY_CONVERTED")
        {
            return Conflict(new { code = error, message = "Mission has already been converted to a project." });
        }

        if (error == "MISSION_NOT_FOUND" || project is null || mission is null)
        {
            return NotFound(new { code = "MISSION_NOT_FOUND", message = "Mission not found." });
        }

        return Ok(new { project, mission });
    }

    private async Task<(string? FullPath, MissionFileMeta? Meta)> GetFileMetaAsync(Guid missionId, Guid fileId)
    {
        (string? path, Data.MissionFileRecord? rec) = await missionStore.GetFilePathAsync(missionId, fileId);
        if (path is null || rec is null) return (null, null);
        return (path, new MissionFileMeta(rec.FileName, rec.ContentType));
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

    private sealed record MissionFileMeta(string FileName, string ContentType);
}
