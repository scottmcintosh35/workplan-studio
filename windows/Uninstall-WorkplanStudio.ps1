#Requires -Version 5.1
#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Removes Workplan Studio from this computer.

.DESCRIPTION
  Removes the IIS sites and app pools, scheduled tasks, firewall rules and program files.
  The database and the Backups folder are kept unless you add -RemoveDatabase (which first takes a final backup)
  and delete the Backups folder yourself. IIS, SQL Server and the certificate are left installed.
#>
[CmdletBinding(SupportsShouldProcess, ConfirmImpact = 'High')]
param(
    [string]$InstallPath = (Join-Path $env:ProgramFiles 'WorkplanStudio'),
    # Also take a final backup and then delete the database.
    [switch]$RemoveDatabase
)
$ErrorActionPreference = 'Stop'
$settingsFile = Join-Path $InstallPath 'workplan.settings.json'
if (-not (Test-Path -LiteralPath $settingsFile)) { throw "No Workplan Studio installation found at $InstallPath (workplan.settings.json is missing)." }
$settings = Get-Content -LiteralPath $settingsFile -Raw | ConvertFrom-Json
$site = $settings.SiteName
if (-not $PSCmdlet.ShouldProcess("Workplan Studio site '$site' in $InstallPath", 'Remove')) { return }
Import-Module WebAdministration

if ($RemoveDatabase) {
    Write-Host "Taking a final backup of $($settings.Database)"
    & (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -NoProfile -ExecutionPolicy Bypass -File (Join-Path $InstallPath 'tools\Backup-WorkplanStudio.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'The final backup failed, so the database was not removed.' }
}
foreach ($name in "$site HTTP redirect", $site) { if (Test-Path "IIS:\Sites\$name") { Remove-Website -Name $name } }
foreach ($pool in "$site-redirect", $site) { if (Test-Path "IIS:\AppPools\$pool") { Remove-WebAppPool -Name $pool } }
foreach ($task in "$site backup", "$site certificate check") { Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue }
foreach ($rule in 'Workplan Studio HTTPS', 'Workplan Studio HTTP') { Remove-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue }

$b = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
$b['Data Source'] = $settings.SqlInstance; $b['Initial Catalog'] = 'master'; $b['Integrated Security'] = $true
$conn = New-Object System.Data.SqlClient.SqlConnection $b.ConnectionString
try {
    $conn.Open()
    $cmd = $conn.CreateCommand()
    if ($RemoveDatabase) {
        $db = $settings.Database.Replace(']', ']]')
        $cmd.CommandText = "IF DB_ID(@d) IS NOT NULL BEGIN ALTER DATABASE [$db] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$db]; END"
        [void]$cmd.Parameters.AddWithValue('@d', $settings.Database); [void]$cmd.ExecuteNonQuery(); $cmd.Parameters.Clear()
    }
    $cmd.CommandText = "IF SUSER_ID(@l) IS NULL RETURN; IF DB_ID(@d) IS NULL OR @drop=1 BEGIN DECLARE @s nvarchar(400)=N'DROP LOGIN '+QUOTENAME(@l); EXEC(@s); END"
    [void]$cmd.Parameters.AddWithValue('@l', "IIS APPPOOL\$site"); [void]$cmd.Parameters.AddWithValue('@d', $settings.Database); [void]$cmd.Parameters.AddWithValue('@drop', [int][bool]$RemoveDatabase)
    [void]$cmd.ExecuteNonQuery()
} catch { Write-Warning "SQL Server cleanup skipped: $($_.Exception.Message)" } finally { $conn.Dispose() }

foreach ($dir in 'site', 'redirect', 'tools', 'docs', 'mpp-reader-source') {
    $path = Join-Path $InstallPath $dir
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
}
Get-ChildItem -LiteralPath $InstallPath -File | Where-Object { $_.Name -ne 'workplan-studio-certificate.cer' } | Remove-Item -Force
Write-Host 'Workplan Studio was removed.' -ForegroundColor Green
if (-not $RemoveDatabase) { Write-Host "The database $($settings.Database) on $($settings.SqlInstance) was kept." }
if (Test-Path -LiteralPath $settings.BackupFolder) { Write-Host "Backups were kept in $($settings.BackupFolder)." }
