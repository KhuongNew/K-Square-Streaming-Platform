param(
  [switch]$Rebuild,
  [switch]$IncludePublic,
  [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$DockerDesktopExe = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'

function Invoke-DockerQuiet {
  param([string[]]$Arguments)
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $null = & docker @Arguments 2>&1
    return $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevPref
  }
}

function Invoke-Docker {
  param([string[]]$Arguments)
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & docker @Arguments 2>&1 | ForEach-Object {
      $line = "$_"
      if ($line -match 'WARNING: Plugin .*docker-model\.exe') { return }
      Write-Host $line
    }
    return $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevPref
  }
}

function Test-Http200 {
  param([string]$Url)
  try {
    $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
    return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400)
  } catch {
    return $false
  }
}

function Wait-DockerReady {
  param([int]$TimeoutSeconds = 120)
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    if ((Invoke-DockerQuiet -Arguments @('info')) -eq 0) {
      return $true
    }
    Start-Sleep -Seconds 3
  }
  return $false
}

function Wait-Http200 {
  param(
    [string]$Url,
    [int]$TimeoutSeconds = 90
  )
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Http200 -Url $Url) {
      return $true
    }
    Start-Sleep -Seconds 2
  }
  return $false
}

try {
  Write-Host '=== K-Square Launcher ===' -ForegroundColor Magenta

  if (-not $Rebuild -and -not $IncludePublic) {
    if ((Test-Http200 -Url 'http://localhost:4000/health') -and (Test-Http200 -Url 'http://localhost:5173')) {
      Write-Host 'K-Square dang chay san!' -ForegroundColor Green
      Write-Host '  Frontend:      http://localhost:5173'
      Write-Host '  API Gateway:   http://localhost:4000'
      Write-Host '  MinIO Console: http://localhost:9001'
      Write-Host ''
      if (-not $NoOpen) {
        Start-Process 'http://localhost:5173' | Out-Null
      }
      exit 0
    }
  }

  if ((Invoke-DockerQuiet -Arguments @('info')) -ne 0) {
    if (Test-Path $DockerDesktopExe) {
      Write-Host 'Dang khoi dong Docker Desktop...' -ForegroundColor Yellow
      Start-Process -FilePath $DockerDesktopExe | Out-Null
    } else {
      throw 'Docker Desktop chua chay va khong tim thay Docker Desktop.exe.'
    }

    if (-not (Wait-DockerReady -TimeoutSeconds 120)) {
      throw 'Het thoi gian cho Docker Desktop san sang (120s).'
    }
  }

  Write-Host 'Docker da san sang. Dang khoi dong he thong K-Square...' -ForegroundColor Cyan
  Set-Location $RepoRoot

  $composeArgs = @('compose')
  if ($IncludePublic) {
    $composeArgs += @('--profile', 'public')
  }
  $composeArgs += @('up', '-d')
  if ($Rebuild) {
    $composeArgs += '--build'
  }

  $composeExit = Invoke-Docker -Arguments $composeArgs
  if ($composeExit -ne 0) {
    throw "docker compose up that bai (ma loi $composeExit)."
  }

  Write-Host 'Dang cho API Gateway (:4000) va Frontend (:5173) san sang...' -ForegroundColor Cyan
  $gwOk = Wait-Http200 -Url 'http://localhost:4000/health' -TimeoutSeconds 90
  $feOk = Wait-Http200 -Url 'http://localhost:5173' -TimeoutSeconds 90

  if (-not $gwOk -or -not $feOk) {
    throw "Dich vu chua san sang dung han (Gateway=$gwOk, Frontend=$feOk)."
  }

  Write-Host ''
  Write-Host 'K-Square da san sang!' -ForegroundColor Green
  Write-Host '  Frontend:      http://localhost:5173'
  Write-Host '  API Gateway:   http://localhost:4000'
  Write-Host '  MinIO Console: http://localhost:9001'
  Write-Host ''

  if (-not $NoOpen) {
    Start-Process 'http://localhost:5173' | Out-Null
  }
} catch {
  Write-Host ''
  Write-Host "LOI: $($_.Exception.Message)" -ForegroundColor Red
  Read-Host 'Nhan Enter de dong'
  exit 1
}
