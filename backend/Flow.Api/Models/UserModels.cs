using System.ComponentModel.DataAnnotations;

namespace Flow.Api.Models;

public static class UserRoles
{
    public const string Employee = "Employee";
    public const string Management = "Management";

    public static bool IsValid(string? role) =>
        string.Equals(role, Employee, StringComparison.OrdinalIgnoreCase) ||
        string.Equals(role, Management, StringComparison.OrdinalIgnoreCase);

    public static string Normalize(string role) =>
        string.Equals(role, Management, StringComparison.OrdinalIgnoreCase)
            ? Management
            : Employee;
}

public static class JobTitles
{
    public const string Engineer = "Engineer";
    public const string Technician = "Technician";
    public const string Worker = "Worker";
    public const string Assistant = "Assistant";

    public static bool IsValid(string? jobTitle) =>
        string.Equals(jobTitle, Engineer, StringComparison.OrdinalIgnoreCase) ||
        string.Equals(jobTitle, Technician, StringComparison.OrdinalIgnoreCase) ||
        string.Equals(jobTitle, Worker, StringComparison.OrdinalIgnoreCase) ||
        string.Equals(jobTitle, Assistant, StringComparison.OrdinalIgnoreCase);

    public static string Normalize(string jobTitle)
    {
        if (string.Equals(jobTitle, Technician, StringComparison.OrdinalIgnoreCase))
        {
            return Technician;
        }

        if (string.Equals(jobTitle, Worker, StringComparison.OrdinalIgnoreCase))
        {
            return Worker;
        }

        if (string.Equals(jobTitle, Assistant, StringComparison.OrdinalIgnoreCase))
        {
            return Assistant;
        }

        return Engineer;
    }
}

public sealed class UserAccount
{
    public Guid Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Role { get; set; } = UserRoles.Employee;
    public string JobTitle { get; set; } = string.Empty;
    public string Department { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime? LastLoginAtUtc { get; set; }
}

public sealed record UserProfileDto(
    Guid Id,
    string Username,
    string FullName,
    string Role,
    string JobTitle,
    string Department,
    bool IsActive,
    DateTime CreatedAtUtc,
    DateTime? LastLoginAtUtc
)
{
    public static UserProfileDto FromAccount(UserAccount account) =>
        new(
            account.Id,
            account.Username,
            account.FullName,
            account.Role,
            account.JobTitle,
            account.Department,
            account.IsActive,
            account.CreatedAtUtc,
            account.LastLoginAtUtc
        );
}

public sealed class LoginRequest
{
    [Required]
    [MinLength(2)]
    [MaxLength(64)]
    public string Username { get; set; } = string.Empty;

    [Required]
    [MinLength(4)]
    [MaxLength(128)]
    public string Password { get; set; } = string.Empty;

    /// <summary>
    /// Optional portal selector ("Employee" or "Management") to enforce role-scoped portal login.
    /// </summary>
    public string? Portal { get; set; }
}

public sealed record LoginResponse(
    string Token,
    DateTime ExpiresAtUtc,
    UserProfileDto User
);

public sealed class CreateUserRequest
{
    [Required]
    [MinLength(3)]
    [MaxLength(64)]
    [RegularExpression(@"^[a-zA-Z0-9._-]+$", ErrorMessage = "Username may only contain letters, numbers, dots, underscores, and hyphens.")]
    public string Username { get; set; } = string.Empty;

    [Required]
    [MinLength(2)]
    [MaxLength(120)]
    public string FullName { get; set; } = string.Empty;

    [Required]
    public string Role { get; set; } = UserRoles.Employee;

    [Required]
    public string JobTitle { get; set; } = JobTitles.Engineer;

    [Required]
    [MinLength(2)]
    [MaxLength(80)]
    public string Department { get; set; } = string.Empty;

    [Required]
    [MinLength(6)]
    [MaxLength(128)]
    public string Password { get; set; } = string.Empty;
}

public sealed class UpdateUserStatusRequest
{
    public bool IsActive { get; set; }
}

public sealed class ResetPasswordRequest
{
    [Required]
    [MinLength(6)]
    [MaxLength(128)]
    public string NewPassword { get; set; } = string.Empty;
}
