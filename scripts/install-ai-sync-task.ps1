param(
    [string]$EndpointUrl = "https://your-atom-server.example.com/api/shortcut/ai-sync",
    [string]$TaskName = "AtomWorkbench-AI-DailySync",
    [switch]$StartNow
)

$ErrorActionPreference = "Stop"
$scriptPath = (Resolve-Path (Join-Path $PSScriptRoot "sync-antigravity-daily.js")).Path
$nodeExe = (Get-Command node -ErrorAction Stop).Source
$stateDir = Join-Path $env:LOCALAPPDATA "atom_workbench_ai_sync"
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

$vbsPath = Join-Path $stateDir "run-hidden.vbs"
$logPath = Join-Path $stateDir "sync.log"

$vbsContent = @"
Set shell = CreateObject("WScript.Shell")
cmd = """$nodeExe"" ""$scriptPath"" --daemon --interval-min 30 --url ""$EndpointUrl"" >> ""$logPath"" 2>&1"
shell.Run "cmd /c """ & cmd & """", 0, False
"@
Set-Content -Path $vbsPath -Value $vbsContent -Encoding ASCII

# Install into user's Windows Startup folder (works without Administrator privileges, zero CMD window flash).
$startupDir = [Environment]::GetFolderPath('Startup')
$startupVbs = Join-Path $startupDir "AtomWorkbench-AI-Sync.vbs"
Copy-Item -Path $vbsPath -Destination $startupVbs -Force

Write-Output "Installed Windows Startup background watcher -> $startupVbs"

if ($StartNow) {
    Start-Process -FilePath "wscript.exe" -ArgumentList "`"$startupVbs`""
    Write-Output "Started background watcher silently."
}
