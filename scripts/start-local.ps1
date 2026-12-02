$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
if (!(Test-Path (Join-Path $projectRoot 'node_modules\vite')) -or !(Test-Path (Join-Path $projectRoot 'cloudflare\node_modules\wrangler'))) {
    throw 'Install the root and Cloudflare dependencies first. See README.md.'
}
if (Get-NetTCPConnection -State Listen -LocalPort 5173,8787 -ErrorAction SilentlyContinue) {
    throw 'Port 5173 or 8787 is already in use.'
}
$apiProcess = Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c','npm run dev:api') -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $projectRoot 'worker.log') -RedirectStandardError (Join-Path $projectRoot 'worker-error.log') -PassThru
$webProcess = Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c','npm run dev') -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $projectRoot 'preview.log') -RedirectStandardError (Join-Path $projectRoot 'preview-error.log') -PassThru
@{frontendPid=$webProcess.Id;backendPid=$apiProcess.Id;url='http://127.0.0.1:5173'} | ConvertTo-Json | Set-Content (Join-Path $projectRoot 'local-processes.json')
Write-Output 'Starting the web preview on http://127.0.0.1:5173 and the Worker on http://127.0.0.1:8787.'
