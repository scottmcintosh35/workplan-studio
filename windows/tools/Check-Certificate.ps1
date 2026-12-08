<#
.SYNOPSIS
  Weekly check of the Workplan Studio HTTPS certificate.

.DESCRIPTION
  Logs to the Application event log, source WorkplanStudio: event 3000 (Information) when the certificate is fine,
  3001 (Warning) when fewer than WarnDays days remain, 3002 (Error) when it has expired or is missing.
  Settings come from workplan.settings.json in the installation folder. See docs\Certificates.md.
#>
param([int]$WarnDays = 60)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$settings = Get-Content -LiteralPath (Join-Path $root 'workplan.settings.json') -Raw | ConvertFrom-Json
$source = 'WorkplanStudio'
if (-not [Diagnostics.EventLog]::SourceExists($source)) { New-EventLog -LogName Application -Source $source }
Import-Module WebAdministration
$binding = Get-WebBinding -Name $settings.SiteName -Protocol https | Select-Object -First 1
$cert = if ($binding) { Get-ChildItem Cert:\LocalMachine\My | Where-Object Thumbprint -eq $binding.certificateHash }
if (-not $cert) {
    Write-EventLog -LogName Application -Source $source -EventId 3002 -EntryType Error -Message "The $($settings.SiteName) HTTPS binding has no certificate in LocalMachine\My."
    exit 1
}
$days = [math]::Floor(($cert.NotAfter - (Get-Date)).TotalDays)
$text = "Workplan Studio certificate $($cert.Subject) (thumbprint $($cert.Thumbprint)) expires $($cert.NotAfter.ToString('yyyy-MM-dd')), in $days days."
if ($days -lt 0) {
    Write-EventLog -LogName Application -Source $source -EventId 3002 -EntryType Error -Message "$text It has expired."; exit 1
} elseif ($days -lt $WarnDays) {
    Write-EventLog -LogName Application -Source $source -EventId 3001 -EntryType Warning -Message "$text Renew it now."
} else {
    Write-EventLog -LogName Application -Source $source -EventId 3000 -EntryType Information -Message $text
}
