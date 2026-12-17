using Flow.Api.Data;
using Flow.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Flow.Api.Controllers;

[ApiController]
[Route("api/audit-logs")]
[Authorize(Roles = UserRoles.Management)]
public sealed class AuditLogsController(IDbContextFactory<FlowDbContext> dbFactory) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetRecent(
        [FromQuery] int limit = 100,
        [FromQuery] string? entityType = null,
        [FromQuery] string? action = null)
    {
        limit = Math.Clamp(limit, 1, 500);

        await using FlowDbContext db = await dbFactory.CreateDbContextAsync();
        IQueryable<AuditLogRecord> query = db.AuditLogs.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(entityType))
        {
            string normalizedEntity = entityType.Trim();
            query = query.Where(a => a.EntityType == normalizedEntity);
        }

        if (!string.IsNullOrWhiteSpace(action))
        {
            string normalizedAction = action.Trim();
            query = query.Where(a => a.Action == normalizedAction);
        }

        List<AuditLogRecord> rows = await query
            .OrderByDescending(a => a.OccurredAtUtc)
            .ThenByDescending(a => a.Id)
            .Take(limit)
            .ToListAsync();

        return Ok(rows);
    }
}
