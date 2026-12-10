#Requires -Version 5.1
#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Installs or upgrades Workplan Studio for Windows (IIS + ASP.NET 4.8 + SQL Server Express).

.DESCRIPTION
  Run from an elevated Windows PowerShell 5.1 prompt in the folder you extracted the release zip to.
  The script:
    1. turns on IIS with ASP.NET 4.8 and the features the site needs;
    2. uses an existing SQL Server instance, or installs SQL Server 2022 Express with -InstallSqlExpress;
    3. creates (or upgrades) the database and lets only the site's own app pool identity run its procedures;
    4. copies the site to InstallPath, creates the IIS app pool, HTTPS site and an optional http -> https redirect;
    5. registers a nightly verified database backup and a weekly certificate check;
    6. optionally creates the first administrator (-AdminUsername). Otherwise the first visit to the site asks for one.

  Re-running the script upgrades the site files and database procedures and keeps your data, accounts and settings.

.EXAMPLE
  .\Install-WorkplanStudio.ps1 -HostName planner.example.org -AdminUsername admin

.EXAMPLE
  .\Install-WorkplanStudio.ps1 -InstallSqlExpress -AcceptSqlServerLicenseTerms -HostName planner.example.org -SupportEmail helpdesk@example.org
#>
[CmdletBinding()]
param(
    # Name people type in the browser, e.g. planner.example.org. Defaults to this computer's full DNS name.
    [string]$HostName,
    [string]$InstallPath = (Join-Path $env:ProgramFiles 'WorkplanStudio'),
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$')]
    [string]$SiteName = 'WorkplanStudio',
    [ValidateRange(1, 65535)][int]$HttpsPort = 443,
    [ValidateRange(1, 65535)][int]$HttpPort = 80,
    # Skip the site that sends http:// visitors to https://.
    [switch]$NoHttpRedirect,
    [switch]$LoopbackOnly,
    # Thumbprint of a certificate already in Cert:\LocalMachine\My. Without it a 5-year self-signed certificate is created.
    [string]$CertificateThumbprint,
    [string]$SqlInstance = '.\SQLEXPRESS',
    [ValidatePattern('^[A-Za-z][A-Za-z0-9_]{0,99}$')]
    [string]$Database = 'WorkplanStudio',
    # Download and install SQL Server 2022 Express (instance SQLEXPRESS) if SqlInstance cannot be reached.
    [switch]$InstallSqlExpress,
    [switch]$AcceptSqlServerLicenseTerms,
    [ValidateLength(1, 80)][string]$SiteTitle = 'Workplan Studio',
    [string]$SupportEmail = '',
    # Create the first administrator now instead of on the first visit to the site.
    [ValidatePattern('^[A-Za-z0-9._-]{1,64}$')]
    [string]$AdminUsername,
    [string]$AdminFullName = 'Administrator',
    [Security.SecureString]$AdminPassword,
    [string]$BackupFolder,
    [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')]
    [string]$BackupTime = '02:00',
    [switch]$NoScheduledTasks
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$package = $PSScriptRoot
$version = '1.0.0'
function Step([string]$text) { Write-Host "==> $text" -ForegroundColor Cyan }
function Note([string]$text) { Write-Host "    $text" }
function Warn([string]$text) { Write-Warning $text }

foreach ($required in 'site\index.html', 'site\web.config', 'database\Schema.sql', 'database\LocalAccounts.sql', 'database\Seed.sql', 'tools\Backup-WorkplanStudio.ps1') {
    if (-not (Test-Path -LiteralPath (Join-Path $package $required))) { throw "The installation package is incomplete: $required is missing. Extract the whole release zip and run the script from that folder." }
}
if ($SupportEmail -and $SupportEmail -notmatch '^[^@\s"<>]+@[^@\s"<>]+\.[^@\s"<>]+$') { throw 'SupportEmail is not a valid email address.' }
if (-not $HostName) {
    $HostName = [Net.Dns]::GetHostEntry($env:COMPUTERNAME).HostName.ToLowerInvariant()
}
if ($HostName -notmatch '^[A-Za-z0-9]([A-Za-z0-9-]{0,62})(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}))*$') { throw "HostName '$HostName' is not a valid DNS name." }
$settingsFile = Join-Path $InstallPath 'workplan.settings.json'
$previous = if (Test-Path -LiteralPath $settingsFile) { Get-Content -LiteralPath $settingsFile -Raw | ConvertFrom-Json }
if (-not $BackupFolder) { $BackupFolder = if ($previous -and $previous.BackupFolder) { $previous.BackupFolder } else { Join-Path $InstallPath 'Backups' } }
if (-not $PSBoundParameters.ContainsKey('SupportEmail') -and $previous -and $previous.SupportEmail) { $SupportEmail = $previous.SupportEmail }
$siteUrl = 'https://' + $HostName + $(if ($HttpsPort -ne 443) { ":$HttpsPort" } else { '' }) + '/'
$poolIdentity = "IIS APPPOOL\$SiteName"

# ---------------------------------------------------------------- 1. IIS and ASP.NET 4.8
Step 'Checking .NET Framework 4.8'
$release = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' -ErrorAction SilentlyContinue).Release
if (-not $release -or $release -lt 528040) { throw '.NET Framework 4.8 or later is required. Install it from https://dotnet.microsoft.com/download/dotnet-framework/net48 and run this script again.' }

Step 'Turning on IIS and ASP.NET 4.8'
$os = Get-CimInstance Win32_OperatingSystem
if ($os.ProductType -ne 1) {
    $features = 'Web-Server', 'Web-Default-Doc', 'Web-Static-Content', 'Web-Http-Errors', 'Web-Http-Redirect', 'Web-Http-Logging',
        'Web-Stat-Compression', 'Web-Filtering', 'Web-Net-Ext45', 'Web-Asp-Net45', 'Web-ISAPI-Ext', 'Web-ISAPI-Filter', 'Web-Mgmt-Console'
    $result = Install-WindowsFeature -Name $features
    if ($result.RestartNeeded -eq 'Yes') { throw 'RESTART_REQUIRED: Windows needs a restart to finish turning on IIS. Restart, then run Setup again.' }
} else {
    $features = 'IIS-WebServerRole', 'IIS-WebServer', 'IIS-CommonHttpFeatures', 'IIS-DefaultDocument', 'IIS-StaticContent', 'IIS-HttpErrors',
        'IIS-HttpRedirect', 'IIS-HealthAndDiagnostics', 'IIS-HttpLogging', 'IIS-Performance', 'IIS-HttpCompressionStatic', 'IIS-Security',
        'IIS-RequestFiltering', 'IIS-ApplicationDevelopment', 'NetFx4Extended-ASPNET45', 'IIS-NetFxExtensibility45', 'IIS-ISAPIExtensions',
        'IIS-ISAPIFilter', 'IIS-ASPNET45', 'IIS-WebServerManagementTools', 'IIS-ManagementConsole'
    $result = Enable-WindowsOptionalFeature -Online -FeatureName $features -All -NoRestart
    if ($result.RestartNeeded) { throw 'RESTART_REQUIRED: Windows needs a restart to finish turning on IIS. Restart, then run Setup again.' }
}
Import-Module WebAdministration
# The app pool's virtual account (IIS APPPOOL\<name>) must exist before SQL Server can grant it access.
if (-not (Test-Path "IIS:\AppPools\$SiteName")) { New-WebAppPool -Name $SiteName | Out-Null }

# ---------------------------------------------------------------- 2. SQL Server
function New-SqlConnection([string]$databaseName) {
    $b = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
    $b['Data Source'] = $SqlInstance; $b['Initial Catalog'] = $databaseName; $b['Integrated Security'] = $true; $b['Connect Timeout'] = 15
    New-Object System.Data.SqlClient.SqlConnection $b.ConnectionString
}
function Test-Sql {
    $c = New-SqlConnection 'master'
    try { $c.Open(); return $true } catch { return $false } finally { $c.Dispose() }
}
function Invoke-Sql([System.Data.SqlClient.SqlConnection]$conn, [string]$text, [hashtable]$params = @{}) {
    $cmd = $conn.CreateCommand(); $cmd.CommandTimeout = 600; $cmd.CommandText = $text
    foreach ($k in $params.Keys) { [void]$cmd.Parameters.AddWithValue($k, $params[$k]) }
    try { return $cmd.ExecuteScalar() } finally { $cmd.Dispose() }
}
function Invoke-SqlFile([System.Data.SqlClient.SqlConnection]$conn, [string]$path) {
    $batches = [regex]::Split([IO.File]::ReadAllText($path), '(?im)^\s*GO\s*$')
    foreach ($batch in $batches) { if ($batch.Trim()) { [void](Invoke-Sql $conn $batch) } }
}

Step "Connecting to SQL Server $SqlInstance"
if (-not (Test-Sql)) {
    if (-not $InstallSqlExpress) {
        throw "Cannot connect to SQL Server '$SqlInstance' as $env:USERDOMAIN\$env:USERNAME. Install SQL Server Express first, pass -SqlInstance, or run again with -InstallSqlExpress -AcceptSqlServerLicenseTerms."
    }
    if (-not $AcceptSqlServerLicenseTerms) { throw 'Read the SQL Server Express license terms (https://go.microsoft.com/fwlink/?LinkId=2262632) and add -AcceptSqlServerLicenseTerms to accept them.' }
    if ($SqlInstance -ne '.\SQLEXPRESS') { throw '-InstallSqlExpress installs the instance .\SQLEXPRESS. Remove -SqlInstance or set it to .\SQLEXPRESS.' }
    Step 'Downloading SQL Server 2022 Express from Microsoft'
    $work = Join-Path $env:TEMP ('WorkplanSql-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $work | Out-Null
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $bootstrap = Join-Path $work 'SQL2022-SSEI-Expr.exe'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://go.microsoft.com/fwlink/p/?linkid=2216019' -OutFile $bootstrap
    $sig = Get-AuthenticodeSignature -FilePath $bootstrap
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw 'The downloaded SQL Server installer is not signed by Microsoft. Stopping.' }
    $media = Join-Path $work 'media'
    $p = Start-Process -FilePath $bootstrap -ArgumentList '/ACTION=Download', "/MEDIAPATH=`"$media`"", '/MEDIATYPE=Core', '/QUIET' -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "Downloading SQL Server Express failed (exit code $($p.ExitCode))." }
    $sqlPackage = Get-ChildItem -LiteralPath $media -Filter 'SQLEXPR*.exe' | Select-Object -First 1
    if (-not $sqlPackage) { throw 'The SQL Server Express download did not produce an installer.' }
    $sig = Get-AuthenticodeSignature -FilePath $sqlPackage.FullName
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw 'The SQL Server Express package is not signed by Microsoft. Stopping.' }
    $extract = Join-Path $work 'setup'
    $p = Start-Process -FilePath $sqlPackage.FullName -ArgumentList '/Q', "/x:`"$extract`"" -Wait -PassThru
    if ($p.ExitCode -ne 0 -or -not (Test-Path (Join-Path $extract 'setup.exe'))) { throw "Extracting SQL Server Express failed (exit code $($p.ExitCode))." }
    Step 'Installing SQL Server 2022 Express (this takes several minutes)'
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $setupArgs = '/Q', '/ACTION=Install', '/FEATURES=SQLEngine', '/INSTANCENAME=SQLEXPRESS', '/IACCEPTSQLSERVERLICENSETERMS',
        "/SQLSYSADMINACCOUNTS=`"$me`" `"BUILTIN\Administrators`"", '/TCPENABLED=0', '/NPENABLED=0', '/UPDATEENABLED=0', '/SQLSVCSTARTUPTYPE=Automatic'
    $p = Start-Process -FilePath (Join-Path $extract 'setup.exe') -ArgumentList $setupArgs -Wait -PassThru
    if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) { throw "SQL Server Express setup failed (exit code $($p.ExitCode)). See C:\Program Files\Microsoft SQL Server\160\Setup Bootstrap\Log\Summary.txt." }
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Test-Sql)) { throw 'SQL Server Express was installed but cannot be reached yet. Restart Windows and run this script again.' }
}
$master = New-SqlConnection 'master'; $master.Open()
try {
    if ((Invoke-Sql $master 'SELECT IS_SRVROLEMEMBER(''sysadmin'')') -ne 1) { throw "$env:USERDOMAIN\$env:USERNAME must be a SQL Server administrator (sysadmin) on $SqlInstance to install the database." }
    $sqlVersion = [int](Invoke-Sql $master 'SELECT CONVERT(int,SERVERPROPERTY(''ProductMajorVersion''))')
    if ($sqlVersion -lt 15) { throw 'SQL Server 2019 or later is required (the procedures use CREATE OR ALTER and JSON functions).' }
    $isNew = (Invoke-Sql $master 'SELECT DB_ID(@d)' @{ '@d' = $Database }) -is [DBNull]
    if ($isNew) {
        Step "Creating database $Database"
        [void](Invoke-Sql $master "CREATE DATABASE [$Database]")
        [void](Invoke-Sql $master "ALTER DATABASE [$Database] SET RECOVERY SIMPLE")
    } else { Step "Upgrading existing database $Database" }
    # The app pool identity signs in to SQL Server with Windows authentication.
    foreach ($login in $poolIdentity, 'NT AUTHORITY\SYSTEM') {
        [void](Invoke-Sql $master "IF SUSER_ID(@l) IS NULL BEGIN DECLARE @s nvarchar(400)=N'CREATE LOGIN '+QUOTENAME(@l)+N' FROM WINDOWS'; EXEC(@s); END" @{ '@l' = $login })
    }
    # The nightly backup task runs as SYSTEM; RESTORE VERIFYONLY needs CREATE ANY DATABASE.
    [void](Invoke-Sql $master "GRANT CREATE ANY DATABASE TO [NT AUTHORITY\SYSTEM]")
} finally { $master.Dispose() }

$db = New-SqlConnection $Database; $db.Open()
try {
    if ((Invoke-Sql $db "SELECT OBJECT_ID('dbo.MeridianWorkspace','U')") -is [DBNull]) {
        Note 'Creating tables and procedures'
        Invoke-SqlFile $db (Join-Path $package 'database\Schema.sql')
    }
    Note 'Updating account procedures'
    Invoke-SqlFile $db (Join-Path $package 'database\LocalAccounts.sql')
    Invoke-SqlFile $db (Join-Path $package 'database\Seed.sql')
    if ($isNew -or $PSBoundParameters.ContainsKey('SiteTitle')) {
        [void](Invoke-Sql $db 'UPDATE dbo.CountySettings SET SiteTitle=@t,Revision=NEWID() WHERE Id=1' @{ '@t' = $SiteTitle })
    }
    foreach ($user in $poolIdentity, 'NT AUTHORITY\SYSTEM') {
        [void](Invoke-Sql $db "IF USER_ID(@u) IS NULL BEGIN DECLARE @s nvarchar(600)=N'CREATE USER '+QUOTENAME(@u)+N' FOR LOGIN '+QUOTENAME(@u); EXEC(@s); END" @{ '@u' = $user })
    }
    # The site may only run the stored procedures; it cannot read or change tables directly.
    [void](Invoke-Sql $db "GRANT EXECUTE ON SCHEMA::dbo TO [$poolIdentity]")
    [void](Invoke-Sql $db "ALTER ROLE db_backupoperator ADD MEMBER [NT AUTHORITY\SYSTEM]")

    if ($AdminUsername) {
        if ((Invoke-Sql $db 'EXEC dbo.LocalSetupNeeded') -eq 1) {
            Step "Creating administrator account $AdminUsername"
            if (-not $AdminPassword) {
                $AdminPassword = Read-Host -AsSecureString "Password for $AdminUsername (12-128 characters)"
                $again = Read-Host -AsSecureString 'Type it again'
            } else { $again = $AdminPassword }
            $ptr1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($AdminPassword)
            $ptr2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($again)
            try {
                $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr1)
                if ($plain -ne [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr2)) { throw 'The passwords do not match.' }
                if ($plain.Length -lt 12 -or $plain.Length -gt 128) { throw 'Use a password of 12 to 128 characters.' }
                $salt = New-Object byte[] 16
                [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($salt)
                $kdf = New-Object Security.Cryptography.Rfc2898DeriveBytes -ArgumentList ([Text.Encoding]::UTF8.GetBytes($plain)), $salt, 210000, ([Security.Cryptography.HashAlgorithmName]::SHA256)
                $hash = 'pbkdf2-sha256$210000$' + [Convert]::ToBase64String($salt) + '$' + [Convert]::ToBase64String($kdf.GetBytes(32))
                $kdf.Dispose(); $plain = $null
            } finally {
                [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr1); [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr2)
            }
            [void](Invoke-Sql $db 'EXEC dbo.LocalCreateFirstAdmin @username,@full,@email,@hash,@address' @{
                '@username' = $AdminUsername; '@full' = $AdminFullName; '@email' = $SupportEmail; '@hash' = $hash; '@address' = 'installer' })
        } else { Note 'Accounts already exist, so -AdminUsername was ignored.' }
    }
    $needsSetup = (Invoke-Sql $db 'EXEC dbo.LocalSetupNeeded') -eq 1
} finally { $db.Dispose() }

# ---------------------------------------------------------------- 3. Files
Step "Copying files to $InstallPath"
$siteDir = Join-Path $InstallPath 'site'
$existingConfig = Join-Path $siteDir 'web.config'
$keep = @{}
if (Test-Path -LiteralPath $existingConfig) {
    [xml]$old = Get-Content -LiteralPath $existingConfig -Raw
    foreach ($node in $old.configuration.appSettings.add) { $keep[$node.key] = $node.value }
}
if (Get-WebAppPoolState -Name $SiteName -ErrorAction SilentlyContinue) { Stop-WebAppPool -Name $SiteName -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force -Path $InstallPath, $siteDir, (Join-Path $InstallPath 'tools'), (Join-Path $InstallPath 'docs'), $BackupFolder | Out-Null
# Permit the local SQL Server service to write database backups into the chosen folder.
$localService = if ($SqlInstance -match '^(\.|\(local\)|localhost|127\.0\.0\.1)\\([A-Za-z0-9_]+)$') { 'MSSQL$' + $Matches[2] } elseif ($SqlInstance -match '^(\.|\(local\)|localhost|127\.0\.0\.1)$') { 'MSSQLSERVER' }
if ($localService -and (Get-Service -Name $localService -ErrorAction SilentlyContinue)) {
    & icacls.exe $BackupFolder /grant "NT SERVICE\${localService}:(OI)(CI)M" /Q | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not grant the SQL Server service access to the backup folder.' }
}
$null = robocopy (Join-Path $package 'site') $siteDir /MIR /XD App_Data /NFL /NDL /NJH /NJS /NP /R:2 /W:2
if ($LASTEXITCODE -ge 8) { throw "Copying the site failed (robocopy exit code $LASTEXITCODE)." }
$null = robocopy (Join-Path $package 'tools') (Join-Path $InstallPath 'tools') /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2
if (Test-Path (Join-Path $package 'docs')) { $null = robocopy (Join-Path $package 'docs') (Join-Path $InstallPath 'docs') /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2 }
foreach ($f in 'README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md', 'Uninstall-WorkplanStudio.ps1') {
    if (Test-Path (Join-Path $package $f)) { Copy-Item -LiteralPath (Join-Path $package $f) -Destination $InstallPath -Force }
}
if (Test-Path (Join-Path $package 'mpp-reader')) { $null = robocopy (Join-Path $package 'mpp-reader') (Join-Path $InstallPath 'mpp-reader-source') /MIR /NFL /NDL /NJH /NJS /NP }
New-Item -ItemType Directory -Force -Path (Join-Path $siteDir 'App_Data') | Out-Null

$utf8 = New-Object Text.UTF8Encoding $false
$appServer = if ($SqlInstance -match '^(\.|\(local\)|localhost|127\.0\.0\.1|' + [regex]::Escape($env:COMPUTERNAME) + ')(\\|$)') { 'lpc:' + $SqlInstance } else { $SqlInstance }
[xml]$config = Get-Content -LiteralPath $existingConfig -Raw
$config.configuration.connectionStrings.add.connectionString = "Server=$appServer;Database=$Database;Integrated Security=SSPI;Application Name=Workplan Studio"
foreach ($node in $config.configuration.appSettings.add) { if ($keep.ContainsKey($node.key)) { $node.value = $keep[$node.key] } }
$config.Save($existingConfig)
$help = "window.CountyHelpSettings = {`n  supportEmail: " + (ConvertTo-Json $SupportEmail) + "`n};`n"
[IO.File]::WriteAllText((Join-Path $siteDir 'help-settings.js'), $help, $utf8)
$settings = [ordered]@{
    Version = $version; SiteName = $SiteName; HostName = $HostName; HttpsPort = $HttpsPort; SqlInstance = $SqlInstance
    Database = $Database; BackupFolder = $BackupFolder; BackupCopyTarget = ''; KeepDays = 30; SupportEmail = $SupportEmail
}
if ($previous) {
    if ($previous.BackupCopyTarget) { $settings.BackupCopyTarget = $previous.BackupCopyTarget }
    if ($previous.KeepDays) { $settings.KeepDays = $previous.KeepDays }
}
[IO.File]::WriteAllText($settingsFile, ($settings | ConvertTo-Json), $utf8)

# The site needs read access to its files and write access only to App_Data (temporary MPP imports).
& icacls.exe $siteDir /grant "${poolIdentity}:(OI)(CI)RX" /T /Q | Out-Null
& icacls.exe (Join-Path $siteDir 'App_Data') /grant "${poolIdentity}:(OI)(CI)M" /T /Q | Out-Null
& icacls.exe $settingsFile /inheritance:r /grant 'BUILTIN\Administrators:F' 'NT AUTHORITY\SYSTEM:F' /Q | Out-Null

# ---------------------------------------------------------------- 4. Certificate, app pool and sites
Step 'Configuring IIS'
if ($CertificateThumbprint) {
    $CertificateThumbprint = ($CertificateThumbprint -replace '[^0-9A-Fa-f]', '').ToUpperInvariant()
    $cert = Get-ChildItem Cert:\LocalMachine\My | Where-Object Thumbprint -eq $CertificateThumbprint
    if (-not $cert) { throw "No certificate with thumbprint $CertificateThumbprint in Cert:\LocalMachine\My." }
} else {
    $existing = Get-WebBinding -Name $SiteName -Protocol https -ErrorAction SilentlyContinue | Select-Object -First 1
    $cert = if ($existing -and $existing.certificateHash) { Get-ChildItem Cert:\LocalMachine\My | Where-Object Thumbprint -eq $existing.certificateHash }
    if (-not $cert) {
        Note "Creating a self-signed certificate for $HostName (valid 5 years)"
        $names = @($HostName); $short = $HostName.Split('.')[0]; if ($short -ne $HostName) { $names += $short }
        $cert = New-SelfSignedCertificate -DnsName $names -CertStoreLocation Cert:\LocalMachine\My -NotAfter (Get-Date).AddYears(5) `
            -FriendlyName 'Workplan Studio' -KeyExportPolicy NonExportable -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256
        Export-Certificate -Cert $cert -FilePath (Join-Path $InstallPath 'workplan-studio-certificate.cer') | Out-Null
        $selfSigned = $true
    }
}

if (-not (Test-Path "IIS:\AppPools\$SiteName")) { New-WebAppPool -Name $SiteName | Out-Null }
Set-ItemProperty "IIS:\AppPools\$SiteName" -Name managedRuntimeVersion -Value 'v4.0'
Set-ItemProperty "IIS:\AppPools\$SiteName" -Name managedPipelineMode -Value 0
Set-ItemProperty "IIS:\AppPools\$SiteName" -Name processModel.identityType -Value 4
Set-ItemProperty "IIS:\AppPools\$SiteName" -Name processModel.loadUserProfile -Value $true

$hostHeader = if ($HostName -match '\.') { $HostName } else { '' }
$bindIP = if ($LoopbackOnly) { '127.0.0.1' } else { '*' }
if (-not (Test-Path "IIS:\Sites\$SiteName")) {
    $clash = Get-WebBinding -Protocol https | Where-Object { $_.bindingInformation -eq "${bindIP}:${HttpsPort}:$hostHeader" }
    if ($clash) { throw "Another IIS site already uses https port $HttpsPort for '$hostHeader'. Choose another -HttpsPort or -HostName." }
    New-Website -Name $SiteName -PhysicalPath $siteDir -ApplicationPool $SiteName -Port $HttpsPort -IPAddress $bindIP -Ssl -HostHeader $hostHeader -SslFlags $(if ($hostHeader) { 1 } else { 0 }) | Out-Null
} else {
    Set-ItemProperty "IIS:\Sites\$SiteName" -Name physicalPath -Value $siteDir
    Set-ItemProperty "IIS:\Sites\$SiteName" -Name applicationPool -Value $SiteName
}
$binding = Get-WebBinding -Name $SiteName -Protocol https | Select-Object -First 1
if ($binding.certificateHash -ne $cert.Thumbprint) {
    if ($binding.certificateHash) { $binding.RemoveSslCertificate() }
    $binding.AddSslCertificate($cert.Thumbprint, 'My')
}
$apphost = 'MACHINE/WEBROOT/APPHOST'
Set-WebConfigurationProperty -PSPath $apphost -Location $SiteName -Filter 'system.webServer/security/authentication/anonymousAuthentication' -Name enabled -Value $true
Set-WebConfigurationProperty -PSPath $apphost -Location $SiteName -Filter 'system.webServer/security/authentication/anonymousAuthentication' -Name userName -Value ''
try { Set-WebConfigurationProperty -PSPath $apphost -Location $SiteName -Filter 'system.webServer/security/authentication/windowsAuthentication' -Name enabled -Value $false } catch { }
Set-WebConfigurationProperty -PSPath $apphost -Location $SiteName -Filter 'system.webServer/security/access' -Name sslFlags -Value 'Ssl'
$hsts = Get-WebConfigurationProperty -PSPath $apphost -Location $SiteName -Filter 'system.webServer/httpProtocol/customHeaders' -Name collection | Where-Object name -eq 'Strict-Transport-Security'
if (-not $hsts) { Add-WebConfigurationProperty -PSPath $apphost -Location $SiteName -Filter 'system.webServer/httpProtocol/customHeaders' -Name collection -Value @{ name = 'Strict-Transport-Security'; value = 'max-age=31536000' } }

if (-not $NoHttpRedirect) {
    $redirectName = "$SiteName HTTP redirect"
    $redirectDir = Join-Path $InstallPath 'redirect'
    New-Item -ItemType Directory -Force -Path $redirectDir | Out-Null
    $target = 'https://' + $HostName + $(if ($HttpsPort -ne 443) { ":$HttpsPort" } else { '' }) + '$S$Q'
    $redirectConfig = "<?xml version=`"1.0`" encoding=`"utf-8`"?>`r`n<configuration><system.webServer><httpRedirect enabled=`"true`" destination=`"$([Security.SecurityElement]::Escape($target))`" exactDestination=`"true`" httpResponseStatus=`"Permanent`" /></system.webServer></configuration>`r`n"
    [IO.File]::WriteAllText((Join-Path $redirectDir 'web.config'), $redirectConfig, $utf8)
    & icacls.exe $redirectDir /grant "IIS_IUSRS:(OI)(CI)RX" /Q | Out-Null
    if (-not (Test-Path "IIS:\Sites\$redirectName")) {
        $clash = Get-WebBinding -Protocol http | Where-Object { $_.bindingInformation -eq "*:${HttpPort}:$hostHeader" -or ($hostHeader -eq '' -and $_.bindingInformation -like "*:${HttpPort}:*") }
        if ($clash) {
            Warn "Another IIS site (often 'Default Web Site') already listens on http port $HttpPort. The http -> https redirect was not created. Stop or rebind that site and run this script again, or ignore this if you only use https."
        } else {
            if (-not (Test-Path "IIS:\AppPools\$SiteName-redirect")) { New-WebAppPool -Name "$SiteName-redirect" | Out-Null }
            Set-ItemProperty "IIS:\AppPools\$SiteName-redirect" -Name managedRuntimeVersion -Value ''
            New-Website -Name $redirectName -PhysicalPath $redirectDir -ApplicationPool "$SiteName-redirect" -Port $HttpPort -HostHeader $hostHeader | Out-Null
        }
    }
}
Start-WebAppPool -Name $SiteName -ErrorAction SilentlyContinue
Start-Website -Name $SiteName -ErrorAction SilentlyContinue

foreach ($rule in @(@("Workplan Studio HTTPS", $HttpsPort), @("Workplan Studio HTTP", $HttpPort))) {
    if ($LoopbackOnly) { continue }
    if ($rule[1] -eq $HttpPort -and $NoHttpRedirect) { continue }
    if (-not (Get-NetFirewallRule -DisplayName $rule[0] -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName $rule[0] -Direction Inbound -Protocol TCP -LocalPort $rule[1] -Action Allow -Profile Domain, Private | Out-Null
    }
}

# ---------------------------------------------------------------- 5. Scheduled tasks
if (-not $NoScheduledTasks) {
    Step 'Registering the nightly backup and weekly certificate check'
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    $backupAction = New-ScheduledTaskAction -Execute $ps -Argument ('-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $InstallPath 'tools\Backup-WorkplanStudio.ps1') + '"')
    Register-ScheduledTask -TaskName "$SiteName backup" -Action $backupAction -Trigger (New-ScheduledTaskTrigger -Daily -At $BackupTime) -Principal $principal `
        -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)) -Description 'Verified backup of the Workplan Studio database.' -Force | Out-Null
    $certAction = New-ScheduledTaskAction -Execute $ps -Argument ('-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $InstallPath 'tools\Check-Certificate.ps1') + '"')
    Register-ScheduledTask -TaskName "$SiteName certificate check" -Action $certAction -Trigger (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At '07:00') -Principal $principal `
        -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable) -Description 'Logs a warning in the Application event log 60 days before the Workplan Studio certificate expires.' -Force | Out-Null
}

# ---------------------------------------------------------------- Done
Write-Host ''
Write-Host "Workplan Studio $version is installed." -ForegroundColor Green
Write-Host "  Address:   $siteUrl"
Write-Host "  Files:     $InstallPath"
Write-Host "  Database:  $Database on $SqlInstance"
Write-Host "  Backups:   $BackupFolder (daily at $BackupTime)"
if ($selfSigned) {
    Write-Host ''
    Write-Host '  The site uses a new self-signed certificate. So browsers trust it, import' -ForegroundColor Yellow
    Write-Host "  $(Join-Path $InstallPath 'workplan-studio-certificate.cer') into Trusted Root Certification Authorities" -ForegroundColor Yellow
    Write-Host '  on each computer (for a domain, with Group Policy). See docs\Certificates.md.' -ForegroundColor Yellow
}
if ($needsSetup) {
    Write-Host ''
    Write-Host "  Next: open $siteUrl now and create the administrator account." -ForegroundColor Yellow
    Write-Host '  Until you do, anyone who can reach the site could create it.' -ForegroundColor Yellow
}
