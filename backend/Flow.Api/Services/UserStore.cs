using Flow.Api.Data;
using Flow.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Flow.Api.Services;

/// <summary>
/// SQL Server-backed user repository. Every mutation also records an
/// <see cref="AuditLogRecord"/> in the same transaction.
/// </summary>
public sealed class UserStore
{
    private readonly IDbContextFactory<FlowDbContext> _dbFactory;
    private readonly PasswordHasher _hasher;

    public UserStore(IDbContextFactory<FlowDbContext> dbFactory, PasswordHasher hasher)
    {
        _dbFactory = dbFactory;
        _hasher = hasher;
    }

    public async Task<IReadOnlyList<UserAccount>> GetAllAsync()
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        List<UserAccount> users = await db.Users.AsNoTracking().ToListAsync();

        return users
            .OrderBy(u => u.Role == UserRoles.Management ? 0 : 1)
            .ThenBy(u => u.Username, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public async Task<UserAccount?> FindByUsernameAsync(string username)
    {
        if (string.IsNullOrWhiteSpace(username))
        {
            return null;
        }

        string normalized = username.Trim();
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        return await db.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Username == normalized);
    }

    public async Task<UserAccount?> FindByIdAsync(Guid id)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        return await db.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == id);
    }

    public async Task RecordLoginAsync(Guid id, string? ipAddress = null)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        UserAccount? user = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (user is null)
        {
            return;
        }

        user.LastLoginAtUtc = DateTime.UtcNow;
        db.LogAudit(
            user.Id,
            user.Username,
            "LOGIN",
            "User",
            user.Id.ToString(),
            "Successful sign-in.",
            ipAddress);

        await db.SaveChangesAsync();
    }

    public async Task RecordFailedLoginAsync(string username, string? ipAddress = null)
    {
        string normalized = string.IsNullOrWhiteSpace(username)
            ? string.Empty
            : username.Trim();

        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        db.LogAudit(
            null,
            normalized,
            "LOGIN_FAILED",
            "User",
            string.Empty,
            "Invalid username or password.",
            ipAddress);

        await db.SaveChangesAsync();
    }

    public async Task RecordBlockedLoginAsync(
        string username,
        string reason,
        string? ipAddress = null)
    {
        string normalized = string.IsNullOrWhiteSpace(username)
            ? string.Empty
            : username.Trim();

        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        db.LogAudit(
            null,
            normalized,
            "LOGIN_BLOCKED",
            "User",
            string.Empty,
            reason,
            ipAddress);

        await db.SaveChangesAsync();
    }

    public async Task<(bool Created, UserAccount? User, string? Error)> CreateAsync(
        CreateUserRequest request,
        Guid? actorId = null,
        string? actorUsername = null)
    {
        string username = request.Username.Trim();
        string fullName = request.FullName.Trim();
        string department = request.Department.Trim();

        if (!UserRoles.IsValid(request.Role))
        {
            return (false, null, "Role must be either Employee or Management.");
        }

        if (!JobTitles.IsValid(request.JobTitle))
        {
            return (false, null, "Job title must be Engineer, Technician, Worker, or Assistant.");
        }

        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        bool exists = await db.Users.AnyAsync(u => u.Username == username);
        if (exists)
        {
            return (false, null, $"Username '{username}' is already taken.");
        }

        var account = new UserAccount
        {
            Id = Guid.NewGuid(),
            Username = username,
            FullName = fullName,
            Role = UserRoles.Normalize(request.Role),
            JobTitle = JobTitles.Normalize(request.JobTitle),
            Department = department,
            PasswordHash = _hasher.Hash(request.Password),
            IsActive = true,
            CreatedAtUtc = DateTime.UtcNow
        };

        db.Users.Add(account);
        db.LogAudit(
            actorId ?? account.Id,
            actorUsername ?? account.Username,
            "USER_CREATED",
            "User",
            account.Id.ToString(),
            $"Role={account.Role}; JobTitle={account.JobTitle}; Department={account.Department}.");

        try
        {
            await db.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            return (false, null, $"Username '{username}' is already taken.");
        }

        return (true, account, null);
    }

    public async Task<UserAccount?> SetActiveStatusAsync(Guid id, bool isActive, Guid? actorId = null, string? actorUsername = null)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        UserAccount? user = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (user is null)
        {
            return null;
        }

        user.IsActive = isActive;
        db.LogAudit(
            actorId,
            actorUsername ?? string.Empty,
            isActive ? "USER_ENABLED" : "USER_DISABLED",
            "User",
            user.Id.ToString(),
            $"Account '{user.Username}' ({(isActive ? "enabled" : "disabled")}).");

        await db.SaveChangesAsync();
        return user;
    }

    public async Task<bool> ResetPasswordAsync(
        Guid id,
        string newPassword,
        Guid? actorId = null,
        string? actorUsername = null)
    {
        await using FlowDbContext db = await _dbFactory.CreateDbContextAsync();
        UserAccount? user = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (user is null)
        {
            return false;
        }

        user.PasswordHash = _hasher.Hash(newPassword);
        db.LogAudit(
            actorId,
            actorUsername ?? string.Empty,
            "PASSWORD_RESET",
            "User",
            user.Id.ToString(),
            $"Password reset for '{user.Username}'.");

        await db.SaveChangesAsync();
        return true;
    }
}
