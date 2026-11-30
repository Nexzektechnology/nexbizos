# Docker deployment

## Release scope

This release provides the connected business workflows listed in [implementation status](roadmap.md). Run one application instance against its own persistent SQLite volume. The Caddy service terminates HTTPS and forwards to the private application service. This deployment targets a Docker host with persistent local disks, a public IP, inbound ports 80 and 443, and DNS for a domain you control.

## Launch

1. Clone `https://github.com/Nexzektechnology/nexbizos.git` on the Docker host.
2. Copy `.env.example` to `.env` and set `NEXBIZOS_DOMAIN` to the hostname whose DNS points to that host. Set only the hostname, without a scheme or path.
3. Run `docker compose up -d --build` and check `docker compose ps`. The application must become healthy before the HTTPS proxy starts.
4. Open the configured HTTPS address, create the intended business workspace and sign in. Run an authorized test sale and return, and reconcile stock and finance.
5. Set `NEXBIZOS_ALLOW_REGISTRATION=0` in `.env` when the intended businesses have been created, then run `docker compose up -d`. Existing users can continue to sign in. New workspace registration will display a closed-registration message.

The named `business-data` volume stores accounts, sessions and business records. The source upload excludes the local database. An existing local workspace needs a verified private database transfer if it is to become the hosted workspace. A fresh deployment starts with an empty database and separate accounts.

## Verification and operations

`docker compose ps` shows service health. `docker compose logs --tail=100 app proxy` shows recent startup and proxy messages. `GET /healthz` checks that the application can query its database. The production application requires an exact HTTPS `NEXBIZOS_ORIGIN` and automatically uses secure session cookies. Compose derives the origin from the configured domain.

GitHub Actions checks JavaScript syntax, integration tests, the application Docker build, container health and Compose configuration on every push and pull request. The application serves its source directly. The Docker image is its deployable build artifact.

Owner and manager writes are enforced at the server boundary. Cashier responses omit product costs, inventory values, supplier purchasing records, expenses and private account balances. Owners can disable team members and revoke their sessions. Users can change their password in Settings, which signs out their other sessions. Account recovery through email, additional permission configuration and automated notifications remain future work.

## Backup and restore

Create a consistent database backup while the app is running, using a unique destination for each snapshot.

```sh
docker compose exec app node scripts/backup.mjs /app/backups/pre-release.sqlite
docker compose cp app:/app/backups/pre-release.sqlite ./pre-release.sqlite
```

The backup command uses SQLite's backup API and checks the resulting file with `PRAGMA integrity_check`. Keep the copied snapshot on protected storage outside the Docker host and establish a retention schedule. Choose unique filenames for subsequent backups. Backup files contain business data and password hashes.

To restore, first create a backup of the current state and arrange a maintenance window. Stop the application service, mount its existing data volume in a maintenance container and restore the chosen snapshot as `nexbizos.sqlite`, with ownership readable and writable by the image's `node` user. Retire the old database and its `-wal` and `-shm` companions together while the application remains stopped. Restart the application, verify login and compare the expected sales, stock and account balances. Keep the previous snapshot until that verification passes.

## Update and rollback

Record the running Git commit and take a verified off-host backup before an update. Pull the desired release, run `docker compose up -d --build` and check health plus a business smoke test. For rollback, check out the previous verified commit and rebuild. This release adds a `disabled` column with a default for existing user records and retains compatibility with stored business transactions. Future migrations need their own rollback assessment before release.

The Docker image uses the maintained Node 24 image family. Refresh and verify it regularly through CI. Container construction and the production configuration are prepared in the repository. Live hosting, DNS, certificate issuance and an external smoke test require the selected Docker host and domain.
