# Workplan Studio for Windows

Workplan Studio is a self-hosted scheduling and team task-board workspace. This folder is the **Windows Server / IIS** edition. It has the same browser workspace as the Linux edition (Gantt chart, linked tasks, calendars, baselines, resource views, Planner boards, combined multi-project schedules, staff meeting reviews and the Help Center). It runs on IIS with ASP.NET 4.8 and SQL Server Express.

People sign in with a **username and password**, as in the Linux edition. Administrators add accounts, set roles, reset passwords and review sign-in activity in **Project > Manage users**. No Active Directory domain is needed.

Copyright (c) 2026 Scott McIntosh. Released under the [MIT License](LICENSE). See [third-party notices](THIRD-PARTY-NOTICES.md) for the bundled ExcelJS library and for the optional SQL Server Express download.

## Requirements

- Windows Server 2016 or later (2022 recommended), or Windows 10/11 Pro for a small test install
- .NET Framework 4.8 (included in Windows Server 2022 and current Windows 10/11)
- SQL Server 2019 or later. The free **SQL Server Express** is enough; the installer can download and install SQL Server 2022 Express for you.
- An administrator account on the server. The installer must be run as a SQL Server administrator (sysadmin). The account that installs SQL Server Express is one automatically.
- A DNS name for the site (for example `planner.example.org`) that points to the server, and TCP port 443 open from your users' network

## Install with the setup program (easiest)

1. Download `WorkplanStudio-Setup-<version>.exe` from the [Releases](https://github.com/scottmcintosh35/workplan-studio/releases) page. You can check it against the `.sha256` file next to it.
2. Run it and allow the administrator prompt. The program is not code-signed yet, so Windows SmartScreen may show *Windows protected your PC*: choose **More info > Run anyway**.
3. In the setup window, choose the hostname and HTTPS port, whether to install SQL Server 2022 Express, and the administrator account, accept the licences, then choose **Install**.

Setup installs to `C:\Program Files\WorkplanStudio`, adds Workplan Studio shortcuts to the Start menu and (optionally) the desktop, and adds Workplan Studio to **Settings > Apps** so it can be uninstalled there. Running setup again on an installed server reinstalls it and keeps your accounts, settings and data. Setup logs are saved in `%LOCALAPPDATA%\WorkplanStudio\SetupLogs`. If the setup window does not appear, run `WorkplanStudio-Setup-Diagnostic-<version>.exe`, which shows a console and writes a startup log.

To install from the command line instead, or to set options the setup window doesn't offer, follow the steps below.

## Install

1. Download `WorkplanStudio-Windows-<version>.zip` from the [Releases](https://github.com/scottmcintosh35/workplan-studio/releases) page and extract it on the server, for example to `C:\Temp\WorkplanStudio`.
2. Open **Windows PowerShell as Administrator** in that folder. Windows marks downloaded scripts as coming from the internet, so unblock them first:

   ```powershell
   Get-ChildItem -Recurse | Unblock-File
   ```

3. Run the installer. Pick one:

   ```powershell
   # SQL Server Express is already installed (instance .\SQLEXPRESS)
   .\Install-WorkplanStudio.ps1 -HostName planner.example.org -AdminUsername admin

   # Let the installer download and install SQL Server 2022 Express first
   .\Install-WorkplanStudio.ps1 -InstallSqlExpress -AcceptSqlServerLicenseTerms -HostName planner.example.org -AdminUsername admin
   ```

   With `-AdminUsername` the script asks for that administrator's password (12–128 characters). If you leave it out, the first person to open the site is asked to create the administrator account, so open the site straight after installing.

   If PowerShell refuses to run the script, allow it for this window only: `Set-ExecutionPolicy -Scope Process Bypass`.

4. Open `https://planner.example.org`, sign in, then add your users in **Project > Manage users**. Each new user gets a temporary password, shown once, and chooses their own password at first sign-in.

The installer:

- turns on IIS, ASP.NET 4.8 and the IIS features the site needs;
- creates the `WorkplanStudio` database (or upgrades it) and lets the site's own app pool identity run only the database's stored procedures;
- copies the site to `C:\Program Files\WorkplanStudio`, creates the IIS app pool and HTTPS site, and an http → https redirect on port 80;
- creates a 5-year self-signed certificate if you don't give it one (see [Certificates](docs/Certificates.md));
- registers a nightly verified database backup (2:00 AM) and a weekly certificate-expiry check;
- opens the firewall for ports 443 and 80 on Domain and Private networks.

### Installer options

| Option | Default | Meaning |
| --- | --- | --- |
| `-HostName` | this computer's DNS name | Name people type in the browser. Used for the certificate and the IIS binding. |
| `-CertificateThumbprint` | (creates self-signed) | Use a certificate already in *Local Computer > Personal*, e.g. from your certificate authority. |
| `-AdminUsername`, `-AdminFullName` | (first visit) | Create the first administrator during install. |
| `-SiteTitle` | `Workplan Studio` | Name shown in the header and browser tab. Administrators can change it later. |
| `-SupportEmail` | (none) | Address used by Help > Contact support. |
| `-SqlInstance` | `.\SQLEXPRESS` | SQL Server instance. |
| `-Database` | `WorkplanStudio` | Database name. |
| `-InstallSqlExpress`, `-AcceptSqlServerLicenseTerms` | off | Download and install SQL Server 2022 Express from Microsoft. |
| `-InstallPath` | `C:\Program Files\WorkplanStudio` | Program folder. |
| `-SiteName` | `WorkplanStudio` | IIS site and app pool name. |
| `-HttpsPort`, `-HttpPort` | `443`, `80` | Ports. |
| `-NoHttpRedirect` | off | Don't create the http → https redirect site. |
| `-BackupFolder`, `-BackupTime` | `<InstallPath>\Backups`, `02:00` | Where and when the nightly backup runs. |
| `-NoScheduledTasks` | off | Don't register the backup and certificate tasks. |

If another site (often *Default Web Site*) already uses port 80, the installer skips the redirect and tells you. Stop that site, or give it a different port, and run the installer again.

## Upgrade

Extract the new release and run `Install-WorkplanStudio.ps1` again with the same `-SiteName`, `-InstallPath` and `-Database`. Your projects, accounts, settings, certificate and backup settings are kept. Take a backup first: `& 'C:\Program Files\WorkplanStudio\tools\Backup-WorkplanStudio.ps1'`.

## Roles

| Role | Can |
| --- | --- |
| Administrator | Everything, plus manage users, delete projects, change the site title and assignment sync |
| Manager | Edit project plans and approve submitted hours |
| Editor | Create and edit projects and tasks |
| Staff | Read plans, post comments and files, submit hours |
| Reader | View plans and discussions |

Sign-in security: passwords are stored as salted PBKDF2-SHA256 hashes; five wrong passwords lock an account for 15 minutes; sessions last 8 hours (`SessionHours` in `site\web.config`); session cookies are HttpOnly, Secure and SameSite=Strict; pages only load scripts from the site itself (Content-Security-Policy).

## Backups

The **WorkplanStudio backup** scheduled task writes a verified backup to the `Backups` folder each night and keeps the two newest backups plus anything from the last 30 days. To also copy each backup to another server or NAS, set `BackupCopyTarget` in `C:\Program Files\WorkplanStudio\workplan.settings.json` to a UNC folder such as `\\nas01\backups\workplan`. The task runs as SYSTEM, so on a domain allow the server's computer account (`DOMAIN\SERVER$`) to write there. A failed check or copy is written to `last-verify-error.txt` or `last-copy-error.txt` in the backup folder, and the task shows as failed in Task Scheduler.

To restore, use SQL Server Management Studio or `RESTORE DATABASE [WorkplanStudio] FROM DISK='...' WITH REPLACE` while the site's app pool is stopped.

## Opening Microsoft Project (.mpp) files

Workplan Studio opens and saves Microsoft Project **XML** files with no extra software. Opening binary **.mpp** files needs an optional reader that is not included in this package. See [mpp-reader/README.md](mpp-reader/README.md). Saving as `.mpp` is not available; save as XML and open that in Microsoft Project.

## Uninstall

If you installed with the setup program, uninstall from **Settings > Apps > Workplan Studio**. It does the same as the command below and also removes the shortcuts.

```powershell
& 'C:\Program Files\WorkplanStudio\Uninstall-WorkplanStudio.ps1'
```

This removes the sites, app pools, scheduled tasks, firewall rules and program files, and keeps the database and backups. Add `-RemoveDatabase` to take a final backup and then delete the database. IIS, SQL Server and the certificate stay installed.

## Troubleshooting

- **Browser certificate warning:** the self-signed certificate isn't trusted on that computer yet. See [Certificates](docs/Certificates.md).
- **"The account database is unavailable":** check that the *SQL Server (SQLEXPRESS)* service is running.
- **HTTP 500.19 or 500.21:** ASP.NET 4.8 isn't registered with IIS. Run the installer again; it turns on the missing features.
- **Locked out of every administrator account:** on the server, as a SQL Server administrator, run
  `UPDATE dbo.LocalAccount SET LockedUntil=NULL,Failures=0,Enabled=1 WHERE Username='admin'` in the WorkplanStudio database.
- IIS logs: `C:\inetpub\logs\LogFiles`. Certificate and backup warnings: *Event Viewer > Windows Logs > Application*, source `WorkplanStudio`.

## What's in this folder

| Path | Contents |
| --- | --- |
| `site/` | The web site: browser workspace, ASP.NET endpoints (`*.aspx`, `App_Code/`) and Help Center content |
| `database/` | `Schema.sql` (tables and procedures), `LocalAccounts.sql` (sign-in), `Seed.sql` (starting rows) |
| `tools/` | Backup and certificate-check scripts used by the scheduled tasks |
| `docs/` | Certificate guide |
| `mpp-reader/` | Source of the optional .mpp reader helper |
| `Install-WorkplanStudio.ps1`, `Uninstall-WorkplanStudio.ps1` | Installer and uninstaller |
| `setup/` | Source of the setup program (`WorkplanStudio-Setup-*.exe`). Build it with `setup\build.ps1` (needs Go and go-winres) |
| `Build-Release.ps1` | Builds the release zip from this folder (for maintainers) |
