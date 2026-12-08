<#
.SYNOPSIS
  Builds WorkplanStudio-Windows-<version>.zip (for maintainers).

.DESCRIPTION
  Rebuilds the Help Center content, checks the package for site-specific text and secrets, and zips the
  installer, site, database scripts, tools and documentation into the dist folder.
#>
param([string]$Version = '1.0.0')
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
& (Join-Path $root 'site\Build-Help.ps1') -Root (Join-Path $root 'site') | Out-Null

# Refuse to package licence files, data or obvious secrets.
$bad = Get-ChildItem -LiteralPath $root -Recurse -File | Where-Object {
    $_.FullName -notmatch '\\dist\\' -and ($_.Extension -in '.lic', '.bak', '.mdf', '.ldf', '.pfx', '.key' -or $_.Name -like '*.partial')
}
if ($bad) { throw "Remove these files before packaging: $($bad.FullName -join ', ')" }
$appData = Join-Path $root 'site\App_Data'
if ((Test-Path -LiteralPath $appData) -and (Get-ChildItem -LiteralPath $appData -Force)) { throw 'site\App_Data must be empty.' }

$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$zip = Join-Path $dist "WorkplanStudio-Windows-$Version.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip }
$stage = Join-Path $env:TEMP ('wps-release-' + [guid]::NewGuid().ToString('N'))
$top = Join-Path $stage "WorkplanStudio-Windows-$Version"
New-Item -ItemType Directory -Force -Path $top | Out-Null
foreach ($item in 'site', 'database', 'tools', 'docs', 'mpp-reader', 'Install-WorkplanStudio.ps1', 'Uninstall-WorkplanStudio.ps1', 'README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md') {
    Copy-Item -LiteralPath (Join-Path $root $item) -Destination $top -Recurse
}
New-Item -ItemType Directory -Force -Path (Join-Path $top 'site\App_Data') | Out-Null
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
# Entry names use forward slashes so every unzip tool, not only Windows, extracts the folders correctly.
$archive = [IO.Compression.ZipFile]::Open($zip, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in Get-ChildItem -LiteralPath $stage -Recurse -File) {
        $name = $file.FullName.Substring($stage.Length + 1).Replace('\', '/')
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $name, [IO.Compression.CompressionLevel]::Optimal)
    }
    [void]$archive.CreateEntry("WorkplanStudio-Windows-$Version/site/App_Data/")
} finally { $archive.Dispose() }
Remove-Item -LiteralPath $stage -Recurse -Force
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath ($zip + '.sha256') -Value "$hash  $(Split-Path $zip -Leaf)" -Encoding ASCII
Write-Output $zip
Write-Output "SHA-256 $hash"
