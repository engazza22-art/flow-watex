using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Flow.Api.Models;

namespace Flow.Api.Services;

/// <summary>
/// Issues and validates HMAC-SHA256 signed JWT tokens without external dependencies.
/// </summary>
public sealed class JwtTokenService
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly byte[] _signingKey;
    private readonly string _issuer;
    private readonly TimeSpan _lifetime;

    public JwtTokenService(IConfiguration configuration)
    {
        string? configuredSecret = configuration["Jwt:Secret"];
        if (string.IsNullOrWhiteSpace(configuredSecret))
        {
            // Ephemeral key fallback when no secret is configured; tokens invalidate on restart.
            _signingKey = RandomNumberGenerator.GetBytes(32);
        }
        else
        {
            _signingKey = Encoding.UTF8.GetBytes(configuredSecret);
        }

        _issuer = configuration["Jwt:Issuer"] ?? "Flow.Api";
        int lifetimeMinutes = int.TryParse(configuration["Jwt:LifetimeMinutes"], out int mins) && mins > 0
            ? mins
            : 480;
        _lifetime = TimeSpan.FromMinutes(lifetimeMinutes);
    }

    public (string Token, DateTime ExpiresAtUtc) IssueToken(UserAccount user)
    {
        DateTime now = DateTime.UtcNow;
        DateTime expires = now.Add(_lifetime);

        var header = new { alg = "HS256", typ = "JWT" };
        var payload = new JwtPayload(
            Sub: user.Id.ToString(),
            UniqueName: user.Username,
            Name: user.FullName,
            Role: user.Role,
            Dept: user.Department,
            Iss: _issuer,
            Iat: new DateTimeOffset(now).ToUnixTimeSeconds(),
            Exp: new DateTimeOffset(expires).ToUnixTimeSeconds()
        );

        string headerSegment = Base64UrlEncode(JsonSerializer.SerializeToUtf8Bytes(header, JsonOptions));
        string payloadSegment = Base64UrlEncode(JsonSerializer.SerializeToUtf8Bytes(payload, JsonOptions));
        string signingInput = $"{headerSegment}.{payloadSegment}";
        string signatureSegment = Base64UrlEncode(ComputeSignature(signingInput));

        return ($"{signingInput}.{signatureSegment}", expires);
    }

    public ClaimsPrincipal? ValidateToken(string token)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return null;
        }

        string[] segments = token.Split('.');
        if (segments.Length != 3)
        {
            return null;
        }

        string signingInput = $"{segments[0]}.{segments[1]}";
        byte[] expectedSig = ComputeSignature(signingInput);
        byte[] actualSig;
        try
        {
            actualSig = Base64UrlDecode(segments[2]);
        }
        catch (FormatException)
        {
            return null;
        }

        if (!CryptographicOperations.FixedTimeEquals(actualSig, expectedSig))
        {
            return null;
        }

        JwtPayload? payload;
        try
        {
            byte[] payloadBytes = Base64UrlDecode(segments[1]);
            payload = JsonSerializer.Deserialize<JwtPayload>(payloadBytes, JsonOptions);
        }
        catch
        {
            return null;
        }

        if (payload is null || string.IsNullOrWhiteSpace(payload.Sub))
        {
            return null;
        }

        if (!string.Equals(payload.Iss, _issuer, StringComparison.Ordinal))
        {
            return null;
        }

        long nowUnix = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        if (payload.Exp <= nowUnix)
        {
            return null;
        }

        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, payload.Sub),
            new(ClaimTypes.Name, payload.UniqueName),
            new("full_name", payload.Name),
            new(ClaimTypes.Role, payload.Role),
            new("department", payload.Dept)
        };

        var identity = new ClaimsIdentity(claims, "Bearer");
        return new ClaimsPrincipal(identity);
    }

    private byte[] ComputeSignature(string signingInput)
    {
        using var hmac = new HMACSHA256(_signingKey);
        return hmac.ComputeHash(Encoding.UTF8.GetBytes(signingInput));
    }

    private static string Base64UrlEncode(byte[] data) =>
        Convert.ToBase64String(data).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static byte[] Base64UrlDecode(string segment)
    {
        string padded = segment.Replace('-', '+').Replace('_', '/');
        switch (padded.Length % 4)
        {
            case 2: padded += "=="; break;
            case 3: padded += "="; break;
        }
        return Convert.FromBase64String(padded);
    }

    private sealed record JwtPayload(
        string Sub,
        string UniqueName,
        string Name,
        string Role,
        string Dept,
        string Iss,
        long Iat,
        long Exp
    );
}
