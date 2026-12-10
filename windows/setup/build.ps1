<#
.SYNOPSIS
  Builds the Windows setup program (for maintainers).

.DESCRIPTION
  Runs ..\Build-Release.ps1 to make WorkplanStudio-Windows-<version>.zip, embeds it with the setup window
  (Setup-Gui.ps1) and branding into a Go launcher, and writes to ..\dist:
    WorkplanStudio-Setup-<version>.exe             normal installer (no console window)
    WorkplanStudio-Setup-Diagnostic-<version>.exe  same, with a console and startup log, for troubleshooting
  plus a .sha256 file for each.
  Needs Go (winget install GoLang.Go) and go-winres (go install github.com/tc-hib/go-winres@latest).
#>
param([string]$Version = '1.0.0')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$go = (Get-Command go -ErrorAction SilentlyContinue).Source; if (!$go) { $go = 'C:\Program Files\Go\bin\go.exe' }
$winres = (Get-Command go-winres -ErrorAction SilentlyContinue).Source; if (!$winres) { $winres = Join-Path $env:USERPROFILE 'go\bin\go-winres.exe' }

$zip = & (Join-Path $PSScriptRoot '..\Build-Release.ps1') -Version $Version | Select-Object -First 1
Copy-Item -LiteralPath $zip -Destination (Join-Path $PSScriptRoot 'payload.zip') -Force

& $winres make --in winres\winres.json --arch amd64
if ($LASTEXITCODE) { throw 'go-winres failed' }
$dist = Join-Path $PSScriptRoot '..\dist'
$env:GOOS = 'windows'; $env:GOARCH = 'amd64'; $env:CGO_ENABLED = '0'
$exe = Join-Path $dist "WorkplanStudio-Setup-$Version.exe"
$diag = Join-Path $dist "WorkplanStudio-Setup-Diagnostic-$Version.exe"
& $go build -trimpath -ldflags '-s -w -H windowsgui' -o $exe .
if ($LASTEXITCODE) { throw 'build failed' }
& $go build -trimpath -ldflags '-s -w -X main.diagnostic=true' -o $diag .
if ($LASTEXITCODE) { throw 'diagnostic build failed' }
foreach ($f in $exe, $diag) {
    $hash = (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content -LiteralPath ($f + '.sha256') -Value "$hash  $(Split-Path $f -Leaf)" -Encoding ASCII
    Write-Output "$f`nSHA-256 $hash"
}
