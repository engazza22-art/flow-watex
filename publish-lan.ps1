$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "1/3 Building frontend..." -ForegroundColor Cyan
Push-Location (Join-Path $Root "frontend")
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
Pop-Location

Write-Host "2/3 Copying frontend build to backend/Flow.Api/wwwroot..." -ForegroundColor Cyan
$WwwRoot = Join-Path $Root "backend\Flow.Api\wwwroot"
if (Test-Path $WwwRoot) {
    Remove-Item -Recurse -Force $WwwRoot
}
New-Item -ItemType Directory -Path $WwwRoot -Force | Out-Null
Copy-Item -Path (Join-Path $Root "frontend\dist\*") -Destination $WwwRoot -Recurse -Force

Write-Host "3/3 Publishing Flow.Api LAN release..." -ForegroundColor Cyan
$LanOut = Join-Path $Root "lan-release"
Push-Location (Join-Path $Root "backend\Flow.Api")
dotnet publish -c Release -p:BaseOutputPath=bin\LanBuild\ -o $LanOut
if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
Pop-Location

Copy-Item -Path (Join-Path $Root "start-lan.bat") -Destination (Join-Path $LanOut "start-lan.bat") -Force

Write-Host ""
Write-Host "LAN package is ready at: $LanOut" -ForegroundColor Green
Write-Host "Run $LanOut\start-lan.bat to start the server on http://0.0.0.0:5084" -ForegroundColor Green
