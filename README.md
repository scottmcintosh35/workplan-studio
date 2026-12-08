# Workplan Studio

Workplan Studio is a self-hosted scheduling and team task-board workspace. The scheduler includes linked tasks, working calendars, a Gantt chart, baselines and resource views. The team board has buckets, assignments, a grid and a calendar. Administrators can change the workspace title, manage local users and review account events.

![Fictional community garden schedule](docs/sample-schedule.png)

Copyright (c) 2026 Scott McIntosh. Workplan Studio’s original code and documentation are available under the [MIT License](LICENSE). For dependencies and their separate terms, see the [third-party notices](THIRD-PARTY-NOTICES.md).

**Windows Server edition:** an IIS + SQL Server Express version with the same workspace, username and password sign-in and a one-command PowerShell installer is in [windows/](windows/README.md). Download it from the Releases page (`WorkplanStudio-Windows-*.zip`).

**Linux feature scope:** the host implements workspace read/write, local accounts, account-specific schedule preferences, Planner plans and settings, and native project archives. Some commands inherited from the scheduler still depend on services exclusive to its previous host and can return HTTP 501, including Microsoft Project conversion. The Activity panel (live refresh, discussion and attachments, save history with undo, and timesheet approval), Planner card comments, links and files, staff meeting reviews and Help Center article ratings are supported. Project groups are not shared between local accounts. This package does not include an MPP converter or a directory-authentication service.

## Install with Portainer on a LAN

Use this option for a **new** installation on an x86-64 Linux Docker Standalone host, including a host managed through Portainer Agent. The stack builds Workplan Studio v0.2.6 from pinned public source on that host. Allow outbound access for the vendor images, source and build dependencies. Choose a unique stack name and an unused LAN port. Restrict that port to your administrator’s workstation until first-admin enrollment is complete.

1. In Portainer select the target Docker environment, then **Stacks → Add stack → Repository** (Git repository). Give it a name such as `workplan-lan`.
2. Enter `https://github.com/scottmcintosh35/workplan-studio` as the repository URL, `refs/heads/main` as the reference and `compose.portainer.yaml` as the Compose path. Use this single file.
3. Add the following stack environment variables. Keep the database passwords in your password manager and reuse them on redeployment.

   | Variable | Value |
   | --- | --- |
   | `LAN_IP` | The LAN IPv4 address assigned to the **target Docker host**. |
   | `WEB_PORT` | An available TCP port. Defaults to `18082`. |
   | `MSSQL_SA_PASSWORD` | A unique password for SQL administration. |
   | `PLANNER_APP_PASSWORD` | A different unique password for the app’s SQL login. For each password use 24–64 random characters including uppercase, lowercase and digits. |
   | `ACCEPT_SQL_EULA` | Set to `Y` if you accept the [SQL Server container terms](https://go.microsoft.com/fwlink/?linkid=857698). |

4. Click **Deploy the stack**. The first deployment downloads and compiles the source. Once SQL is healthy, `init` creates the schema and verifies the application login. The web service starts after initialization succeeds. **Exited (0)** is expected for both `compile` and `init`. If deployment fails, inspect the logs for the first failed service, correct the setting and redeploy with the same stack name, passwords and volumes.
5. From an allowed LAN workstation, open `http://SERVER_LAN_IP:18082/ready` using your chosen address and port. Once it returns `"ready":true`, visit `/setup` at the same address, create your first administrator and sign in. Users can now open the site directly without an SSH tunnel. HTTP exposes credentials and cookies to network observers. Use this configuration on a trusted test LAN and use HTTPS for regular team access.

SQL uses a persistent stack-scoped volume and has no host port. Reuse the stack to retain accounts and projects. The compiled application uses a separate cache volume. This recipe pins application version v0.2.6 and checks its exact commit before building.

**Upgrading an existing Portainer stack:** when a new release is pinned in `compose.portainer.yaml` on `main`, back up the database as described in [Configuration and recovery](#configuration-and-recovery), then open the stack in Portainer and choose **Pull and redeploy**. Keep the same stack name, environment variables and volumes. The `compile` service builds the new version next to the cached previous build, `init` applies the database changes, and `app` starts once they succeed; `/ready` returns `"ready":true` again when the upgrade is complete. Optional variables: `SIGNIN_ATTEMPTS_PER_MINUTE` (default 30), `AUDIT_RETENTION_DAYS` (default 0, keep all; otherwise at least 90), and the backup settings `BACKUP_TIME`, `BACKUP_KEEP_DAYS`, `BACKUP_PATH` and `TZ` described in [Automatic backups](#automatic-backups).

## Ubuntu terminal and direct LAN access

For a fresh install, clone the source in an Ubuntu terminal with Git installed:

```sh
git clone https://github.com/scottmcintosh35/workplan-studio.git
cd workplan-studio
```

Follow [Install with optional Express on Ubuntu](#install-with-optional-express-on-ubuntu) to initialize the database and enroll the first administrator privately. For an existing install, use its current Compose directory, database and `.env`.

For direct browser access on a trusted test LAN, find the server address with `ip -br -4 addr` and choose an unused port such as 18082. Edit the following entries with `nano .env`. Replace `SERVER_LAN_IP` in both places with the server’s LAN IPv4 address.

```dotenv
BIND_ADDRESS=SERVER_LAN_IP
WEB_PORT=18082
APP_BASE_URL=http://SERVER_LAN_IP:18082
COOKIE_SECURE=false
```

Apply the settings and check the published address:

```sh
sudo docker compose -f compose.yaml -f compose.express.yaml up -d --no-deps app
sudo docker compose -f compose.yaml -f compose.express.yaml port app 8080
```

On a LAN workstation, open `http://SERVER_LAN_IP:18082/ready` and check for `"ready":true`, then sign in at `http://SERVER_LAN_IP:18082`. Users can close the terminal and use this address without an SSH tunnel. Restrict access to intended clients. Plain HTTP exposes credentials and session cookies to network observers. Use HTTPS for regular team use.

For later updates, run `git pull --ff-only` in the cloned directory on `main`. This downloads new source. To deploy it, follow [Configuration and recovery](#configuration-and-recovery) for backup and database updates, then rebuild with `sudo docker compose -f compose.yaml -f compose.express.yaml up -d --build app`. A directory unpacked from a ZIP or tarball needs a separate Git checkout for future pulls.

## Requirements and database choice

Use an x86-64 Linux machine for the bundled SQL Server 2022 Express option, Docker Engine with Compose v2 or newer, Python 3 and an outbound connection for build dependencies. Allocate at least 4 GiB RAM for a small evaluation and persistent disk for SQL data and backups. Use a fresh dedicated database instance for the first install. Initialization uses the fixed database name **MeridianPlanner** and runtime login **planner_app**; running it against an existing database with those names can change it.

The application requires SQL Server 2022-compatible T-SQL. Use Express for a small installation or connect to your own supported SQL Server. Express is a separate vendor dependency downloaded by Docker under [its own terms](https://learn.microsoft.com/en-us/sql/linux/sql-server-linux-editions-and-components-2022?view=sql-server-ver16). PostgreSQL or SQLite would require a storage port.

## Install with optional Express on Ubuntu

Run these commands in the release checkout. For an existing SQL Server, use the next section instead.

1. Create a private configuration file. The generator refuses to overwrite an existing one.
   ```sh
   python3 tools/configure.py
   ```
2. Review the vendor's SQL Server container terms. If you accept them, edit `.env` and set `ACCEPT_SQL_EULA=Y`. Keep the generated passwords private. The default publishes the web port on loopback. SQL has no published port.
3. Start the database, initialize the empty workspace, and start the app. Stop on any failure.
   ```sh
   docker compose -f compose.yaml -f compose.express.yaml up -d --wait sql
   docker compose -f compose.yaml -f compose.express.yaml run --rm --build init
   docker compose -f compose.yaml -f compose.express.yaml up -d --build app
   curl --retry 15 --retry-all-errors --retry-delay 2 -fsS http://127.0.0.1:8080/ready
   ```
4. When readiness returns `"ready":true`, open `http://localhost:8080/setup` on the host. From a remote workstation, use `ssh -N -L 8080:127.0.0.1:8080 user@your-server` and open the same localhost URL. Create the first administrator and sign in. There is no default password. Once an account exists, visiting `/setup` returns 404. Enrollment and its completion marker share one database transaction.
5. Open the account menu and choose **Users** to add a Viewer, Contributor or Project Manager. Change the header label under **Settings**. Create a project and task, reload, and sign in as a Viewer to check read-only access.

## Use an existing database server

Generate `.env` as above. Set `SQL_HOST=hostname,1433`, `SQL_ADMIN_USER`, and `MSSQL_SA_PASSWORD` for a database administrator able to create the database, login, schema and grants. Set `SQL_TRUST_CERT=false` and ensure the client trusts the database certificate. Give the application a separate generated password. The initialization job creates the application login if absent. The app service receives only the application password.

```sh
docker compose run --rm --build init
docker compose up -d --build app
```

## Run directly on Ubuntu without Docker

Provide a dedicated SQL Server reachable from Ubuntu. Install Python 3, libargon2-1 and the [.NET 10 SDK for Ubuntu](https://learn.microsoft.com/en-us/dotnet/core/install/linux-ubuntu-install). Run the commands as a dedicated unprivileged service account in a private checkout. Configure the SQL host and credentials in `.env` as described above. For these shell commands, quote any manually supplied values containing shell metacharacters.

```sh
python3 tools/excel.py
dotnet restore app --locked-mode
dotnet publish app --no-restore -c Release -o publish
set -a
. ./.env
set +a
cd publish
dotnet Foundation.dll db-init
unset MSSQL_SA_PASSWORD
ASPNETCORE_URLS=http://127.0.0.1:8080 dotnet Foundation.dll
```

Keep the process running or supervise the last command with systemd, using the published directory as WorkingDirectory and a protected service environment file without administrator credentials. Check `/ready` and complete enrollment. Builds fetch the pinned ExcelJS archive once. For an offline build, use `python3 tools/excel.py /path/to/exceljs-4.4.0.tgz` and a populated NuGet feed.

## Configuration and recovery

- Set `APP_BASE_URL` to the browser origin. With a TLS reverse proxy, set `COOKIE_SECURE=true` and use an HTTPS origin. For alternate Compose bindings set `BIND_ADDRESS` and `WEB_PORT`. Enroll the administrator over loopback first. Restrict access to trusted networks and forward traffic through HTTPS. HTTP exposes credentials to anyone able to observe the connection.
- Logins use local passwords hashed with Argon2id. The server generates a fresh cryptographic session token on successful login, stores its hash and expiry in SQL, and issues an HttpOnly SameSite cookie. Antiforgery keys are generated by the framework and stored in the `localid.DataProtectionKey` table, so open forms keep working across restarts. Sign-in attempts are limited per client address (`SIGNIN_ATTEMPTS_PER_MINUTE`, default 30); behind a reverse proxy all users share the proxy's address, so raise it for large teams.
- Account audit history is kept indefinitely by default. Set `AUDIT_RETENTION_DAYS` (minimum 90) to delete older entries daily. The app's database login can only remove entries older than that period.
- By default, enter just the local username. Setting `ACCOUNT_DOMAIN` also permits a matching domain prefix at sign-in. This is a spelling convention for the same local account. The password is always verified locally.
- Planner reads display names from enabled accounts. A unique full name resolves to the corresponding username. For legacy assignment spellings, edit `web/identity-aliases.js` before building. Map an alias to an existing local username. Authorization checks continue to use actual account identifiers.
- To recover a forgotten administrator password, run `docker compose exec app dotnet Foundation.dll reset-admin USERNAME` from an interactive terminal. For a native installation, run the same dotnet command in the published directory with the app database environment loaded. Enter the new temporary password at the prompt. This requires an existing enabled administrator and never enrolls a new one.
- With the bundled SQL Server (the Portainer stack or `compose.express.yaml`), backups are automatic; see [Automatic backups](#automatic-backups). With your own SQL Server, take regular full SQL backups with checksums. To create one using a SQL administration tool, run `BACKUP DATABASE [MeridianPlanner] TO DISK=N'/var/opt/mssql/data/workplan-before-upgrade.bak' WITH COPY_ONLY,CHECKSUM` using a **new filename**. Run `RESTORE VERIFYONLY FROM DISK=N'/var/opt/mssql/data/workplan-before-upgrade.bak' WITH CHECKSUM`, then copy the backup off the database host. Protect it as confidential. Test a full restore on a different instance, re-establish the application login, and verify project, account and attachment data. Preserve config and custom web assets separately. A portable project export does not back up the installation.
- To upgrade, pause writes, retain the previous release and config, back up and verify SQL, then rebuild and run the new initializer and app (the app reports `/ready` as not ready until the new initializer has run) using the original installation method. Reuse the same credentials and persistent SQL volume. For rollback, restore the backup into a separate database instance, point the previous app version at that copy, verify, then switch traffic. Rolling back a database discards subsequent changes on that copy.

## Automatic backups

The Portainer stack and `compose.express.yaml` include a `backup` container. It backs up the `MeridianPlanner` database when it starts and then every night, checks each file with `RESTORE VERIFYONLY`, and deletes backups older than the retention period. Files are named `MeridianPlanner-YYYYMMDD-HHMMSS.bak` (UTC) and contain all accounts, projects, Planner boards, discussion attachments and settings. Protect them as confidential.

| Variable | Default | Meaning |
| --- | --- | --- |
| `BACKUP_TIME` | `02:30` | Nightly backup time, 24-hour `HH:MM`, in the `TZ` time zone. |
| `TZ` | `UTC` | Time zone for `BACKUP_TIME`, for example `America/Chicago`. |
| `BACKUP_KEEP_DAYS` | `14` | Days to keep backups. Older files are deleted only after a newer backup succeeds. |
| `BACKUP_PATH` | `sql-backups` volume | Where backups are stored. By default this is a Docker volume on the same disk as the database, which protects against mistakes and bad upgrades but not against losing that disk. Set it to an absolute host folder on another disk or a mounted NAS share, for example `/mnt/nas/workplan-backups`; SQL Server writes as user ID 10001, which must be able to write there. |

- **Check it is working:** the `backup` container is **healthy** while the latest backup succeeded and **unhealthy** after a failure. Its log lists each backup and the files it deleted.
- **Take a backup now:** restart the `backup` container. It backs up as soon as it starts, for example before you try something risky.
- **Restore a backup:**
  1. Stop the `app` container.
  2. Open a console in the `sql` container (in Portainer: **Containers → sql → Console**, command `/bin/bash`) and list the backups with `ls /var/opt/mssql/backup`.
  3. Restore one, replacing `FILE` with its name. This replaces the current database:
     ```sh
     SQLCMDPASSWORD="$MSSQL_SA_PASSWORD" /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -Q "ALTER DATABASE [MeridianPlanner] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; RESTORE DATABASE [MeridianPlanner] FROM DISK=N'/var/opt/mssql/backup/FILE.bak' WITH REPLACE; ALTER DATABASE [MeridianPlanner] SET MULTI_USER;"
     ```
  4. Redeploy the stack, or start `init` and then `app`. The initializer reconnects the app's database login, which is required when restoring onto a different server.

## Verification

From the root, with Node.js, Python, Compose and the .NET 10 SDK available:

```sh
node tests/directory.cjs
python3 tests/deployment.py
dotnet run --project tests/WorkspacePolicy
```

Browser tests need a **fresh, disposable** install (they enroll the first administrator) and Chromium:

```sh
cd tests/e2e && npm ci && npx playwright install chromium
E2E_BASE_URL=http://127.0.0.1:8080 npm test
```

In CI they run only after the repository variable `ACCEPT_SQL_EULA` is set to `Y`, which accepts the SQL Server container terms for the disposable test database.

For tests with an offline NuGet mirror, use `dotnet restore tests/WorkspacePolicy --source /path/to/feed -p:NuGetAudit=false` and then `dotnet run --no-restore --project tests/WorkspacePolicy`. Re-enable dependency auditing before releasing. Optional help edits can be rebuilt using PowerShell 7 and `./Build-Help.ps1`; the generated offline bundle ships with the app.

On a **fresh disposable** install only, before you enroll anyone, run `python3 tests/check-account-pages.py --fresh-disposable-port 8080` to exercise enrollment, login, administration, account settings and logout. This test creates accounts and changes settings. Use a separate Compose project and volume for the test.

This preview is intended for trusted internal networks and comes without warranty. See [security reporting](SECURITY.md).
