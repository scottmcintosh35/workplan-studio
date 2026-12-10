param([Parameter(Mandatory=$true)][string]$Launcher,[switch]$Remove)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
# Render crisply on high-DPI displays; the form is scaled from 96 DPI layout below.
try{Add-Type -TypeDefinition 'using System.Runtime.InteropServices;public static class WorkplanDpi{[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();}';[void][WorkplanDpi]::SetProcessDPIAware()}catch{}
[Windows.Forms.Application]::EnableVisualStyles()
$pf=$env:ProgramFiles
$reg='HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\WorkplanStudio'
$default=Join-Path $pf 'WorkplanStudio'
if(Test-Path $reg){$r=Get-ItemProperty $reg; if($r.InstallLocation){$default=$r.InstallLocation}}
if($Remove){$default=Split-Path (Split-Path $Launcher -Parent) -Parent}
$logDir=Join-Path $env:LOCALAPPDATA 'WorkplanStudio\SetupLogs'
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$script:log=Join-Path $logDir ('setup-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.log')

# ---- Theme (colours taken from the Workplan Studio icon) ----
function Rgb($r,$g,$b){[Drawing.Color]::FromArgb($r,$g,$b)}
$navy=Rgb 7 26 58; $accent=Rgb 0 110 210; $accentHover=Rgb 0 96 186; $cyan=Rgb 34 200 238
$ink=Rgb 15 23 42; $muted=Rgb 71 85 105; $rule=Rgb 226 232 240; $surface=Rgb 244 246 250; $disabled=Rgb 186 196 210
$uiFont=New-Object Drawing.Font('Segoe UI',9)
$semi=New-Object Drawing.Font('Segoe UI Semibold',9)

$form=New-Object Windows.Forms.Form
$form.Text='Workplan Studio 1.0.0 Setup'; $form.ClientSize=New-Object Drawing.Size(720,650); $form.StartPosition='CenterScreen';$form.FormBorderStyle='FixedDialog';$form.MaximizeBox=$false;$form.Font=$uiFont
$form.BackColor=[Drawing.Color]::White;$form.ForeColor=$ink;$form.AutoScaleDimensions=New-Object Drawing.SizeF(96,96);$form.AutoScaleMode='Dpi'
$iconFile=Join-Path $PSScriptRoot 'setup.ico'
try{if(Test-Path -LiteralPath $iconFile){$form.Icon=New-Object Drawing.Icon($iconFile)}else{$form.Icon=[Drawing.Icon]::ExtractAssociatedIcon($Launcher)}}catch{}

function Place($control,$x,$y,$w,$h,$parent=$form){$control.SetBounds($x,$y,$w,$h);$parent.Controls.Add($control);return $control}
function Label($s,$x,$y,$w,$h){$c=New-Object Windows.Forms.Label;$c.Text=$s;Place $c $x $y $w $h}
function Hint($s,$x,$y,$w,$h){$c=Label $s $x $y $w $h;$c.ForeColor=$muted;$c}
function Field($s,$x,$y,$w){$c=New-Object Windows.Forms.TextBox;$c.Text=$s;Place $c $x $y $w 23}
function Check($s,$x,$y,$w,$on){$c=New-Object Windows.Forms.CheckBox;$c.Text=$s;$c.Checked=$on;Place $c $x $y $w 24}
function Link($s,$x,$y,$w){$c=New-Object Windows.Forms.LinkLabel;$c.Text=$s;$c.LinkColor=$accent;$c.ActiveLinkColor=$accentHover;$c.LinkBehavior='HoverUnderline';$c.TextAlign='MiddleRight';Place $c $x $y $w 24}
function Section($s,$y){$h=Label $s.ToUpper() 24 $y 672 18;$h.Font=$semi;$h.ForeColor=$accent;$line=New-Object Windows.Forms.Panel;$line.BackColor=$rule;$null=Place $line 24 ($y+19) 672 1;return @($h,$line)}
function Button($s,$x,$y,$w,$parent,$primary){$c=New-Object Windows.Forms.Button;$c.Text=$s;$c.FlatStyle='Flat';$c.Cursor='Hand';$c.UseVisualStyleBackColor=$false
 if($primary){$c.BackColor=$accent;$c.ForeColor=[Drawing.Color]::White;$c.Font=$semi;$c.FlatAppearance.BorderSize=0;$c.FlatAppearance.MouseOverBackColor=$accentHover;$c.add_EnabledChanged({$this.BackColor=$(if($this.Enabled){$accent}else{$disabled})})}
 else{$c.BackColor=[Drawing.Color]::White;$c.ForeColor=$ink;$c.FlatAppearance.BorderColor=Rgb 203 213 225;$c.FlatAppearance.MouseOverBackColor=Rgb 241 245 249}
 Place $c $x $y $w 32 $parent}
function Info($s){[void][Windows.Forms.MessageBox]::Show($form,$s,'Workplan Studio Setup','OK','Information')}

# ---- Header ----
$header=New-Object Windows.Forms.Panel;$header.BackColor=$navy;$null=Place $header 0 0 720 64
$logoFile=Join-Path $PSScriptRoot 'setup-logo.png'
if(Test-Path -LiteralPath $logoFile){$logo=New-Object Windows.Forms.PictureBox;$logo.SizeMode='Zoom';$logo.BackColor=$navy;$logo.Image=[Drawing.Image]::FromFile($logoFile);$null=Place $logo 20 8 48 48 $header}
$title=New-Object Windows.Forms.Label;$title.Text='Workplan Studio';$title.ForeColor=[Drawing.Color]::White;$title.BackColor=$navy;$title.Font=New-Object Drawing.Font('Segoe UI Semibold',16);$null=Place $title 78 6 420 32 $header
$subtitle=New-Object Windows.Forms.Label;$subtitle.Text="Version 1.0.0 setup  $([char]0x00B7)  Internet access may be required";$subtitle.ForeColor=Rgb 160 210 250;$subtitle.BackColor=$navy;$null=Place $subtitle 80 37 600 20 $header
$stripe=New-Object Windows.Forms.Panel;$stripe.BackColor=$cyan;$null=Place $stripe 0 64 720 3

# ---- Installation ----
$null=Section 'Installation' 80
$null=Hint 'Installation folder (a dedicated folder directly in Program Files)' 24 102 672 18
$path=Field $default 24 122 672

# ---- Website ----
$secWeb=Section 'Website' 157
$lblHost=Hint 'Website hostname' 24 179 480 18;$lblPort=Hint 'HTTPS port' 520 179 176 18
$hostBox=Field 'localhost' 24 197 480;$port=Field '443' 520 197 176
$local=Check 'Restrict to this computer (loopback only; recommended for testing)' 24 226 400 $true
$trust=Check 'Trust new local HTTPS certificate on this PC' 432 226 264 $true

# ---- Database ----
$secDb=Section 'Database' 262
$sql=Check 'Install SQL Server 2022 Express if needed (Microsoft download)' 24 284 672 $true
$accept=Check 'I accept the Microsoft SQL Server Express license terms.' 24 308 520 $false
$terms=Link 'Read terms' 556 308 140;$terms.add_LinkClicked({Start-Process 'https://go.microsoft.com/fwlink/?LinkId=2262632'})

# ---- Administrator ----
$secAdmin=Section 'Administrator account' 344
$lblAdmin=Hint 'Username' 24 366 212 18;$lblPw=Hint 'Password (12-128 characters)' 252 366 212 18;$lblConfirm=Hint 'Confirm password' 480 366 216 18
$admin=Field 'admin' 24 384 212;$pw=Field '' 252 384 212;$pw.UseSystemPasswordChar=$true
$confirm=Field '' 480 384 216;$confirm.UseSystemPasswordChar=$true
$note=Hint 'Reinstall retains existing accounts; password is used only if no accounts exist.' 24 411 672 18

# ---- License & options ----
$secOpt=Section 'License and options' 439
$mit=Check 'I accept the Workplan Studio MIT license.' 24 461 290 $false
$license=Link 'Read license' 278 461 100;$license.TextAlign='MiddleLeft';$license.add_LinkClicked({Info (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'LICENSE') -Raw)})
$desktop=Check 'Create desktop shortcut' 480 461 216 $true

# ---- Progress ----
$status=Label 'Ready to install' 24 499 672 20;$status.Font=$semi
$bar=New-Object Windows.Forms.ProgressBar;$null=Place $bar 24 522 672 8
$logBox=New-Object Windows.Forms.TextBox;$logBox.Multiline=$true;$logBox.ReadOnly=$true;$logBox.ScrollBars='Vertical';$logBox.BorderStyle='FixedSingle';$logBox.BackColor=$surface;$logBox.ForeColor=$muted;$logBox.Font=New-Object Drawing.Font('Consolas',8.5);$null=Place $logBox 24 536 672 50

# ---- Footer ----
$footer=New-Object Windows.Forms.Panel;$footer.BackColor=$surface;$null=Place $footer 0 598 720 52
$footLine=New-Object Windows.Forms.Panel;$footLine.BackColor=$rule;$null=Place $footLine 0 0 720 1 $footer
$open=Button 'Open log' 24 10 110 $footer $false;$open.Enabled=$false
$start=Button 'Install' 470 10 110 $footer $true;$close=Button 'Close' 586 10 110 $footer $false
$form.CancelButton=$close

$script:running=$false;$script:success=$false;$script:ps=$null;$script:job=$null;$script:runspace=$null
$script:streamOffsets=@{Information=0;Warning=0;Error=0;Output=0}
$script:output=$null
function Log([string]$line){if([string]::IsNullOrWhiteSpace($line)){return};$logBox.AppendText($line+"`r`n");Add-Content -LiteralPath $script:log -Value $line -Encoding UTF8;$open.Enabled=$true;if($line.StartsWith('==>')){$status.Text=$line.Substring(3).Trim()}}
function LockInputs($lock){foreach($c in @($path,$hostBox,$port,$local,$sql,$accept,$terms,$mit,$license,$admin,$pw,$confirm,$trust,$desktop)){$c.Enabled=(-not $lock)};$start.Enabled=(-not $lock)}
$close.add_Click({$form.Close()});$open.add_Click({Start-Process notepad.exe -ArgumentList ('"'+$script:log+'"')})
$form.add_FormClosing({param($sender,$e);if($script:running){$e.Cancel=$true;Info 'Setup is running. Please allow it to finish before closing.'}})
$local.add_CheckedChanged({if($local.Checked){$hostBox.Text='localhost';$trust.Checked=$true}else{$trust.Checked=$false}})
function ExistingSettings([string]$folder){$f=Join-Path $folder 'workplan.settings.json';if(Test-Path -LiteralPath $f){Get-Content -LiteralPath $f -Raw | ConvertFrom-Json}}
try {if(!$Remove){$prev=ExistingSettings $default;if($prev){$hostBox.Text=$prev.HostName;$port.Text=[string]$prev.HttpsPort;$local.Checked=($prev.HostName -eq 'localhost');try{Import-Module WebAdministration;$oldBinding=Get-WebBinding -Name $prev.SiteName -Protocol https -ErrorAction SilentlyContinue | Select-Object -First 1;if($oldBinding){$local.Checked=([string]$oldBinding.bindingInformation).StartsWith('127.0.0.1:')}}catch{};$hostBox.Text=$prev.HostName;$trust.Checked=$false;$start.Text='Reinstall';$status.Text='Existing installation detected; original settings will be retained.'}}}catch{Info $_.Exception.Message}
if($Remove){
 $subtitle.Text="Remove Workplan Studio  $([char]0x00B7)  Your database and backups will be retained"
 LockInputs $true;$start.Enabled=$true;$start.Text='Uninstall';$status.Text='Ready to uninstall'
 foreach($c in @($secWeb+$secDb+$secAdmin+$secOpt+@($lblHost,$lblPort,$hostBox,$port,$local,$trust,$sql,$accept,$terms,$lblAdmin,$lblPw,$lblConfirm,$admin,$pw,$confirm,$note,$mit,$license,$desktop))){$c.Visible=$false}
 $null=Section 'What happens' 157
 $what=Label ("Removed:  the Workplan Studio website, application files, shortcuts and the Apps list entry.`r`n`r`nKept:  the SQL Server database, database backups, IIS, SQL Server and the local HTTPS certificate.") 24 183 672 64;$what.ForeColor=$muted
 $shift=219;foreach($c in @($status,$bar,$logBox,$footer)){$c.Top-=$shift};$form.ClientSize=New-Object Drawing.Size(720,(650-$shift))
}
$worker={param($package,$exe,$opts,$removeMode,$regPath)
 $ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$p=$opts.InstallPath
 $menu=Join-Path ([Environment]::GetFolderPath('CommonPrograms')) 'Workplan Studio.url';$desk=Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) 'Workplan Studio.url'
 if($removeMode){
  Write-Host '==> Removing website and application (keeping database and backups)'
  & (Join-Path $p 'Uninstall-WorkplanStudio.ps1') -InstallPath $p -Confirm:$false
  if(Test-Path (Join-Path $p 'workplan.settings.json')){throw 'The application settings still exist; uninstall did not finish.'}
  Remove-Item -LiteralPath $menu,$desk -Force -ErrorAction SilentlyContinue
  if(Test-Path $regPath){Remove-Item -LiteralPath $regPath -Force}
  Write-Host '==> Uninstall complete. IIS, SQL Server, certificate, database and backups were retained.';Write-Output 'WORKPLAN_SETUP_SUCCESS';return
 }
 $a=@{InstallPath=$p;HostName=$opts.HostName;HttpsPort=$opts.HttpsPort;SqlInstance=$opts.SqlInstance;Database=$opts.Database;SiteName=$opts.SiteName;NoHttpRedirect=$true}
 if($opts.Loopback){$a.LoopbackOnly=$true};if($opts.InstallSql){$a.InstallSqlExpress=$true;$a.AcceptSqlServerLicenseTerms=$true}
 if($opts.AdminPassword){$a.AdminUsername=$opts.AdminUsername;$a.AdminPassword=$opts.AdminPassword}
 if(!$opts.Previous -and (Get-Module -ListAvailable WebAdministration)){Import-Module WebAdministration;if(Test-Path "IIS:\Sites\$($opts.SiteName)"){throw 'An IIS site named WorkplanStudio already exists. Select its original installation folder.'}}
 if($opts.Previous){
  Write-Host '==> Checking existing IIS binding and backing up database'
  Import-Module WebAdministration
  $binding=Get-WebBinding -Name $opts.SiteName -Protocol https -ErrorAction SilentlyContinue | Select-Object -First 1
  if($binding){$isLocal=([string]$binding.bindingInformation).StartsWith('127.0.0.1:');if($isLocal -ne $opts.Loopback){throw 'Existing IIS binding does not match the chosen loopback/network mode. Reinstall with the original binding mode.'}}
  $ps=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $backup=Join-Path $p 'tools\Backup-WorkplanStudio.ps1';if(!(Test-Path $backup)){throw 'Existing backup tool is missing. Back up the database manually before reinstalling.'}
  & $ps -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $backup
  if($LASTEXITCODE -ne 0){throw 'Pre-install backup failed. No application upgrade was attempted.'}
 }
 & (Join-Path $package 'Install-WorkplanStudio.ps1') @a
 if(!(Test-Path (Join-Path $p 'workplan.settings.json'))){throw 'Setup did not create the configuration file.'}
 Import-Module WebAdministration
 if((Get-Website -Name $opts.SiteName).State -ne 'Started'){throw 'The IIS site is not running.'}
 if((Get-WebAppPoolState -Name $opts.SiteName).Value -ne 'Started'){throw 'The IIS application pool is not running.'}
 if($opts.Trust -and !$opts.Previous){
  $cer=Join-Path $p 'workplan-studio-certificate.cer';if(Test-Path $cer){$c=New-Object Security.Cryptography.X509Certificates.X509Certificate2($cer);$b=Get-WebBinding -Name $opts.SiteName -Protocol https | Select-Object -First 1;if($c.Thumbprint -ne $b.certificateHash -or $c.Subject -ne $c.Issuer){throw 'The certificate is not the expected self-signed IIS certificate; trust was not changed.'};Import-Certificate -FilePath $cer -CertStoreLocation Cert:\LocalMachine\Root | Out-Null;Write-Host '==> Local HTTPS certificate trusted'}
 }
 $url='https://'+$opts.HostName+$(if($opts.HttpsPort -ne 443){':'+$opts.HttpsPort})+'/'
 $setupDir=Join-Path $p 'Setup';New-Item -ItemType Directory -Path $setupDir -Force | Out-Null
 $uninstaller=Join-Path $setupDir 'WorkplanStudio-Setup.exe';if($exe -ne $uninstaller){Copy-Item -LiteralPath $exe -Destination $uninstaller -Force}
 $content="[InternetShortcut]`r`nURL=$url`r`n"
 $icon=Join-Path $setupDir 'WorkplanStudio.ico';$iconSource=Join-Path $package 'setup.ico'
 if(Test-Path -LiteralPath $iconSource){Copy-Item -LiteralPath $iconSource -Destination $icon -Force}
 if(Test-Path -LiteralPath $icon){$content+="IconFile=$icon`r`nIconIndex=0`r`n"}
 Set-Content -LiteralPath $menu -Value $content -Encoding ASCII
 if($opts.Desktop){Set-Content -LiteralPath $desk -Value $content -Encoding ASCII}
 New-Item -Path $regPath -Force | Out-Null
 $properties=@{DisplayName='Workplan Studio';DisplayVersion='1.0.0';Publisher='Scott McIntosh';InstallLocation=$p;DisplayIcon=$uninstaller;UninstallString=('"'+$uninstaller+'" --remove');URLInfoAbout='https://github.com/scottmcintosh35/workplan-studio'}
 foreach($key in $properties.Keys){New-ItemProperty -Path $regPath -Name $key -Value $properties[$key] -PropertyType String -Force | Out-Null}
 foreach($key in 'NoModify','NoRepair'){New-ItemProperty -Path $regPath -Name $key -Value 1 -PropertyType DWord -Force | Out-Null}
 Write-Host "==> Setup complete. Open $url in your browser."
 Write-Output 'WORKPLAN_SETUP_SUCCESS'
}
$timer=New-Object Windows.Forms.Timer;$timer.Interval=300
function Drain {
 foreach($kind in 'Information','Warning','Error'){$stream=$script:ps.Streams.$kind;while($script:streamOffsets[$kind] -lt $stream.Count){$i=$script:streamOffsets[$kind];$script:streamOffsets[$kind]++;Log ([string]$stream[$i])}}

}
$timer.add_Tick({
 try{Drain;if(!$script:job.IsCompleted){return};$timer.Stop();$results=$script:ps.EndInvoke($script:job);foreach($result in $results){if([string]$result -ne 'WORKPLAN_SETUP_SUCCESS'){Log ([string]$result)}};Drain;if('WORKPLAN_SETUP_SUCCESS' -notin @($results)){throw 'Setup did not report completion; review the log before using the application.'};$script:success=$true;$bar.Style='Continuous';$bar.Value=100;$status.Text=if($Remove){'Uninstall finished - data retained'}else{'Setup finished - open your Start menu shortcut'};Info $(if($Remove){'Workplan Studio was removed. Database and backups were kept.'}else{'Setup finished. Open Workplan Studio from the Start menu or desktop. If your browser displays a certificate warning, review the included certificate guide.'})
 }catch{$timer.Stop();Log $_.Exception.Message;$bar.Style='Continuous';$bar.Value=0;$status.Text='Setup stopped - see log';if($_.Exception.Message -match 'RESTART_REQUIRED|Restart Windows'){$status.Text='Restart Windows, then run this installer again.'};Info ($status.Text+"`r`n`r`n"+$_.Exception.Message+"`r`n`r`nLog: "+$script:log)
 }finally{if(!$timer.Enabled){$script:running=$false;$close.Enabled=$true;$script:ps.Dispose();$script:runspace.Dispose();$start.Enabled=$false}}
})
$start.add_Click({
 try{
  $p=[IO.Path]::GetFullPath($path.Text.Trim()).TrimEnd('\');if((Split-Path $p -Parent) -ne $pf -or (Split-Path $p -Leaf) -notmatch '^WorkplanStudio(?:[ A-Za-z0-9_-]{0,40})$'){throw 'Choose a dedicated WorkplanStudio folder directly under Program Files (for example C:\Program Files\WorkplanStudio).'}
  if(Test-Path $p){if((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Installation folder cannot be a junction or symbolic link.'}}
  $prev=ExistingSettings $p
  if($Remove){if(!$prev){throw 'Installation settings are missing.'};if([Windows.Forms.MessageBox]::Show($form,'Remove Workplan Studio? The database and backups will NOT be deleted.','Confirm uninstall','YesNo','Question') -ne 'Yes'){return};$opts=@{InstallPath=$p}}
  else {
   if(!$mit.Checked){throw 'Please review and accept the Workplan Studio license.'};if($sql.Checked -and !$accept.Checked){throw 'Please review and accept the SQL Server Express license, or uncheck automatic SQL installation.'}
   if(Test-Path $reg){$registered=(Get-ItemProperty $reg).InstallLocation;if($registered -and $registered -ne $p){throw 'An installation is already registered at a different folder. Use that folder.'}}
   if(!$prev -and (Test-Path $p) -and @(Get-ChildItem -LiteralPath $p -Force | Where-Object {$_.Name -notin @('Backups','Setup','workplan-studio-certificate.cer')}).Count -gt 0){throw 'Choose an empty dedicated installation folder.'}
   $h=$hostBox.Text.Trim();$n=0;if($h -notmatch '^[A-Za-z0-9]([A-Za-z0-9-]{0,62})(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}))*$'){throw 'Enter a valid DNS hostname.'};if(![int]::TryParse($port.Text,[ref]$n) -or $n -lt 1 -or $n -gt 65535 -or $n -eq 80){throw 'Enter a valid HTTPS port other than 80.'};if($local.Checked -and $h -ne 'localhost'){throw 'Loopback mode requires localhost.'};if(!$prev -and !$local.Checked -and $h -eq 'localhost'){throw 'For network use, enter the DNS hostname that users will access.'}
   $si='.\SQLEXPRESS';$db='WorkplanStudio';$site='WorkplanStudio';$secure=$null
   if($prev){$si=$prev.SqlInstance;$db=$prev.Database;$site=$prev.SiteName;if($prev.HostName -ne $h -or [int]$prev.HttpsPort -ne $n){throw 'Reinstall with the original hostname and HTTPS port.'}}
   if($admin.Text -notmatch '^[A-Za-z0-9._-]{1,64}$'){throw 'Enter a valid administrator username.'};if($pw.Text.Length -lt 12 -or $pw.Text.Length -gt 128 -or $pw.Text -cne $confirm.Text){throw 'Passwords must match and contain 12-128 characters.'};$secure=ConvertTo-SecureString $pw.Text -AsPlainText -Force
   $opts=@{InstallPath=$p;HostName=$h;HttpsPort=$n;Loopback=$local.Checked;InstallSql=($sql.Checked -and $si -eq '.\SQLEXPRESS');AdminUsername=$admin.Text;AdminPassword=$secure;Trust=($trust.Checked -and $local.Checked);Desktop=$desktop.Checked;Previous=$prev;SqlInstance=$si;Database=$db;SiteName=$site}
  }
  $pw.Clear();$confirm.Clear();LockInputs $true;$close.Enabled=$false;$script:running=$true;$bar.Style='Marquee';$status.Text='Starting setup...';Log ('Setup started at '+(Get-Date))
  $script:runspace=[runspacefactory]::CreateRunspace();$script:runspace.Open();$script:ps=[PowerShell]::Create();$script:ps.Runspace=$script:runspace
  [void]$script:ps.AddScript($worker.ToString()).AddArgument($PSScriptRoot).AddArgument($Launcher).AddArgument($opts).AddArgument([bool]$Remove).AddArgument($reg)
  $script:job=$script:ps.BeginInvoke();$timer.Start()
 }catch{$script:running=$false;$close.Enabled=$true;$bar.Style='Continuous';LockInputs $false;Info $_.Exception.Message}
})
$form.add_Shown({$path.SelectionLength=0;$start.Focus()})
Write-Output "WORKPLAN_GUI_STARTING"
[void]$form.ShowDialog()
