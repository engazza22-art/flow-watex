using Flow.Api.Data;
using Flow.Api.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddOpenApi();

string connectionString =
    builder.Configuration.GetConnectionString("FlowDb")
    ?? "Server=(localdb)\\MSSQLLocalDB;Database=Flow;Trusted_Connection=True;MultipleActiveResultSets=true;TrustServerCertificate=true";

builder.Services.AddDbContextFactory<FlowDbContext>(options =>
    options.UseSqlServer(connectionString));

builder.Services.AddSingleton<PasswordHasher>();
builder.Services.AddSingleton<JwtTokenService>();
builder.Services.AddSingleton<UserStore>();
builder.Services.AddSingleton<ProjectStore>();
builder.Services.AddSingleton<MissionStore>();
builder.Services.AddSingleton<NotificationStore>();
builder.Services.AddHostedService<DailyReportReminderService>();

builder.Services
    .AddAuthentication(BearerAuthHandler.SchemeName)
    .AddScheme<AuthenticationSchemeOptions, BearerAuthHandler>(
        BearerAuthHandler.SchemeName,
        _ => { });

builder.Services.AddAuthorization();

builder.Services.AddCors(options =>
{
    options.AddPolicy("FrontendDev", policy =>
    {
        policy.WithOrigins("http://localhost:5173", "http://127.0.0.1:5173")
              .AllowAnyHeader()
              .AllowAnyMethod();
    });
});

var app = builder.Build();

await using (AsyncServiceScope scope = app.Services.CreateAsyncScope())
{
    IDbContextFactory<FlowDbContext> factory =
        scope.ServiceProvider.GetRequiredService<IDbContextFactory<FlowDbContext>>();
    PasswordHasher hasher = scope.ServiceProvider.GetRequiredService<PasswordHasher>();

    await using FlowDbContext db = await factory.CreateDbContextAsync();
    await FlowDbSeeder.InitializeAsync(db, hasher);
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseCors("FrontendDev");
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapFallbackToFile("index.html");

app.Run();
