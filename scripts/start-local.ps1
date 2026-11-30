$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$dataPath = Join-Path $projectRoot '.data'
New-Item -ItemType Directory -Path $dataPath -Force | Out-Null
$nodePath = (Get-Command node -ErrorAction Stop).Source
$nodeVersion = & $nodePath --version
if ([int]($nodeVersion.TrimStart('v').Split('.')[0]) -lt 24) {
    throw 'NEXBIZOS requires Node.js 24 or newer.'
}
$workspaceUrl = 'http://127.0.0.1:3100'
try {
    $existing = Invoke-RestMethod -Uri "$workspaceUrl/api/brand" -TimeoutSec 3
    if ($existing.name -eq 'NEXBIZOS') {
        Write-Output "NEXBIZOS is already running at $workspaceUrl"
        exit 0
    }
    throw 'Port 3100 is being used by another application.'
} catch {
    if ($_.Exception.Message -eq 'Port 3100 is being used by another application.') { throw }
}
$serverPath = Join-Path $projectRoot 'server.js'
$serverProcess = Start-Process -FilePath $nodePath -ArgumentList ('"' + $serverPath + '"') -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $dataPath 'server-output.log') -RedirectStandardError (Join-Path $dataPath 'server-error.log') -PassThru
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    Start-Sleep -Milliseconds 250
    $serverProcess.Refresh()
    if ($serverProcess.HasExited) {
        throw "NEXBIZOS stopped during startup. Check $dataPath\server-error.log."
    }
    try {
        $ready = Invoke-RestMethod -Uri "$workspaceUrl/api/brand" -TimeoutSec 2
        if ($ready.name -eq 'NEXBIZOS') {
            Write-Output "NEXBIZOS is running at $workspaceUrl"
            exit 0
        }
    } catch { }
}
throw 'NEXBIZOS did not become ready. Check the logs in .data.'
