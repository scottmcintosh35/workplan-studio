<#
.SYNOPSIS
  Backs up the Workplan Studio database and checks that the backup can be read.

.DESCRIPTION
  Settings come from workplan.settings.json in the installation folder (written by Install-WorkplanStudio.ps1).
  Each run writes a COPY_ONLY backup with checksums, runs RESTORE VERIFYONLY, keeps the two newest backups plus
  any from the last KeepDays days, and optionally copies the backup to another folder or share (BackupCopyTarget).
  A failed check or copy keeps the local backup, records why in last-verify-error.txt or last-copy-error.txt
  and exits with code 1, so the scheduled task shows the failure.

.PARAMETER ForReconcile
  Also records a verified-backup receipt for the current workspace revision. Assignment sync requires one before
  an administrator applies a reconcile preview. Run it from an elevated PowerShell as a SQL Server administrator.
#>
param([switch]$ForReconcile)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$settings = Get-Content -LiteralPath (Join-Path $root 'workplan.settings.json') -Raw | ConvertFrom-Json
$folder = $settings.BackupFolder
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$prefix = 'WorkplanStudio-'
$stem = $prefix + [datetime]::UtcNow.ToString('yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N')
$pending = Join-Path $folder ($stem + '.partial')
$final = Join-Path $folder ($stem + '.bak')
$keepDays = if ($settings.KeepDays) { [int]$settings.KeepDays } else { 30 }
$builder = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
$builder['Data Source'] = $settings.SqlInstance
$builder['Initial Catalog'] = $settings.Database
$builder['Integrated Security'] = $true
$conn = New-Object System.Data.SqlClient.SqlConnection $builder.ConnectionString
function Invoke-Sql([string]$text, [hashtable]$params = @{}) {
    $cmd = $conn.CreateCommand(); $cmd.CommandTimeout = 0; $cmd.CommandText = $text
    foreach ($k in $params.Keys) { [void]$cmd.Parameters.AddWithValue($k, $params[$k]) }
    try { return $cmd.ExecuteScalar() } finally { $cmd.Dispose() }
}
$verifyError = $null
try {
    $conn.Open()
    $revision = if ($ForReconcile) { Invoke-Sql 'SELECT Revision FROM dbo.MeridianWorkspace WHERE Id=1' }
    $db = $settings.Database.Replace(']', ']]')
    Invoke-Sql "BACKUP DATABASE [$db] TO DISK=@path WITH COPY_ONLY,CHECKSUM" @{ '@path' = $pending } | Out-Null
    if ((Get-Item -LiteralPath $pending).Length -le 0) { throw 'SQL Server did not write the backup.' }
    $status = Join-Path $folder 'last-verify-error.txt'
    try { Invoke-Sql 'RESTORE VERIFYONLY FROM DISK=@path WITH CHECKSUM' @{ '@path' = $pending } | Out-Null }
    catch { $verifyError = $_.Exception.InnerException.Message; if (-not $verifyError) { $verifyError = $_.Exception.Message } }
    Move-Item -LiteralPath $pending -Destination $final
    if ($verifyError) {
        Set-Content -LiteralPath $status -Encoding UTF8 -Value ([datetime]::Now.ToString('s') + ' ' + $final + "`r`n" + $verifyError)
    } elseif (Test-Path -LiteralPath $status) { Remove-Item -LiteralPath $status }
    if ($ForReconcile) {
        if ($verifyError) { throw "The backup could not be verified, so no reconcile receipt was recorded: $verifyError" }
        $now = Invoke-Sql 'SELECT Revision FROM dbo.MeridianWorkspace WHERE Id=1'
        if ($now -ne $revision) { throw 'Someone saved the workspace during the backup. Run this script again.' }
        Invoke-Sql 'IF NOT EXISTS(SELECT 1 FROM dbo.AssignmentBackupReceipt WHERE Revision=@r) INSERT dbo.AssignmentBackupReceipt(Revision,BackupPath) VALUES(@r,@p)' @{ '@r' = $revision; '@p' = $final } | Out-Null
        Write-Output "Recorded a verified backup for workspace revision $revision. You can now apply the reconcile preview."
    }
    $pattern = '^' + [regex]::Escape($prefix) + '\d{8}-\d{6}-[0-9a-f]{32}\.bak$'
    Get-ChildItem -LiteralPath $folder -File -Filter ($prefix + '*.bak') | Where-Object Name -Match $pattern |
        Sort-Object LastWriteTimeUtc -Descending | Select-Object -Skip 2 |
        Where-Object { $_.LastWriteTimeUtc -lt [datetime]::UtcNow.AddDays(-$keepDays) } | Remove-Item
    Write-Output $final
} finally { $conn.Dispose() }

# Optional copy to another disk or share. The scheduled task runs as SYSTEM, so a share must allow this
# computer's account (DOMAIN\COMPUTERNAME$) to write.
$copyError = $null
$target = "$($settings.BackupCopyTarget)".Trim()
$copyStatus = Join-Path $folder 'last-copy-error.txt'
if ($target) {
    try {
        $leaf = Split-Path $final -Leaf
        Copy-Item -LiteralPath $final -Destination (Join-Path $target ($leaf + '.partial'))
        Move-Item -LiteralPath (Join-Path $target ($leaf + '.partial')) -Destination (Join-Path $target $leaf) -Force
        if ((Get-Item -LiteralPath (Join-Path $target $leaf)).Length -ne (Get-Item -LiteralPath $final).Length) { throw 'Copied file size does not match.' }
        Get-ChildItem -LiteralPath $target -File -Filter ($prefix + '*.bak') | Where-Object { $_.Name -match $pattern -and $_.LastWriteTimeUtc -lt [datetime]::UtcNow.AddDays(-$keepDays) } | Remove-Item
        if (Test-Path -LiteralPath $copyStatus) { Remove-Item -LiteralPath $copyStatus }
    } catch {
        $copyError = $_.Exception.Message
        Set-Content -LiteralPath $copyStatus -Encoding UTF8 -Value ([datetime]::Now.ToString('s') + ' ' + $final + ' -> ' + $target + "`r`n" + $copyError)
    }
}
if ($verifyError) { Write-Error "Backup written but RESTORE VERIFYONLY failed: $verifyError"; exit 1 }
if ($copyError) { Write-Error "Backup written but the copy to $target failed: $copyError"; exit 1 }
