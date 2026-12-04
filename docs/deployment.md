# Production deployment

## Hostinger managed Node.js

In hPanel, create a **Web App** and import `Nexzektechnology/nexbizos` from GitHub. Use branch `main`, repository root, the **Other** framework preset, Node.js 24, npm and entry file `server.js`. Keep the build command and output directory empty. Use one app with one SQLite database on the hosting account.

Set these runtime variables before the first deployment.

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `NEXBIZOS_ORIGIN` | The exact public HTTPS origin, without a trailing slash |
| `NEXBIZOS_DATA_DIR` | An absolute path in the hosting account outside `hbuilds` and `public_html`, such as `/home/USER/domains/DOMAIN/nexbizos-data` |
| `NEXBIZOS_ALLOW_REGISTRATION` | `0` to pause onboarding or `1` to accept new workspaces |

Let Hostinger assign the port. Confirm the data directory is writable by the Node.js process and remains private. Hostinger places each deployed build in a separate directory and moves its live symlink on successful deploys. The explicit data directory keeps workspace records and sessions available across updates and restarts.

Enable auto-deployment for `main` in hPanel. Check that a GitHub push triggers a successful deployment, then verify HTTPS, `/healthz`, the web app manifest, login and a controlled POS transaction. Check that the same workspace and transaction survive the next successful deploy. Keep real customer records out of preview deployments and use a separate database directory for a preview if you enable one.

If the hosting plan's GitHub connection belongs to a different account, the repository's **Verify release** workflow can deploy instead. After the initial Hostinger upload and runtime configuration, add a Hostinger API token as the `HOSTINGER_API_TOKEN` GitHub Actions repository secret. Run **Verify release** from `main` once to check the connection. Later pushes to `main` automatically deploy after the application and Docker verification job succeeds. The workflow only uploads the tracked runtime files and uses the existing website's runtime configuration. Rotate the secret before the Hostinger token expires. Use one automatic deployment method per site.

Production automatically takes an integrity-checked SQLite snapshot at startup and daily at 10:45 UTC (11:45 Lagos). It retains seven weekday slots in `NEXBIZOS_BACKUP_DIR`, defaulting to the private `nexbizos-backups` sibling of `NEXBIZOS_DATA_DIR`. On this Hostinger site that is `/home/u487454957/domains/nexbizos.nexzektechnology.com/nexbizos-backups`. Never configure this directory under `public_html`, `hbuilds`, or a served asset directory. Directories use mode 0700 and snapshots 0600. Each slot is replaced atomically only after the new snapshot passes `PRAGMA integrity_check`. A restart catches up after downtime; the daily timer requires the app to be running. Look for `Daily backup created and integrity verified` in runtime logs. Do not add a second cron for the same slots.

These approved backups are on the same Hostinger account; they do not protect against loss of that account. Separate off-host backup storage is not yet configured. A code rollback in hPanel uses the same database, so verify that any schema change supports rollback before releasing it.

## Subscription billing activation

Every workspace receives one seven-day trial, stored in SQLite. Existing workspaces receive their trial once when this schema is first deployed. Restarting or redeploying does not reset it. After expiry, the server blocks business reads, exports, and writes until a verified payment grants access. Billing, sign-in, sign-out and password changes remain available. Expiry retains the workspace records.

In the owner's Paystack account, create a **live monthly plan**, currency **NGN**, amount **₦10,000** (API amount **1000000** kobo). Save `PAYSTACK_SECRET_KEY` and `PAYSTACK_PLAN_CODE` in the Hostinger app's protected runtime environment, then redeploy/restart once to load them. Never commit the key or put it in browser JavaScript. Production rejects test keys. The plan is checked against the fixed price before checkout.

Set Paystack's live webhook URL to `https://nexbizos.nexzektechnology.com/api/billing/webhook`. The app verifies SHA-512 signatures against the raw request and independently verifies successful payments through Paystack. Initial payments must match a server-created checkout, owner email, plan, amount, currency and live mode. Renewals must match a previously verified customer. Stored references prevent replay from extending access. Failed charges and subscription-creation events grant no access. Checkout uses recurring card payments; subscription management uses Paystack's hosted management link.

Subscribing charges immediately and starts a paid month; it does not defer the first charge to trial expiry. Monthly renewal is handled by Paystack. If an expired customer starts a replacement subscription, the old unpaid recurring schedule is disabled first to avoid overlapping renewals. Paystack's monthly dates after the 28th roll to the 28th. Cancellation preserves already-paid access. Public onboarding discloses the seven-day trial and ₦10,000 monthly price.

Before commercial launch, use an authorized live purchase to verify successful checkout, webhook delivery, access restoration and subscription management. No real charge is performed by automated tests. Tests use a mocked Paystack service and separately verify HTTP enforcement after trial expiry. Live credentials, live webhook delivery, renewal and a real payment must be checked in the owner's account; passing local tests alone does not activate payments.

See [Hostinger Node.js deployment and GitHub auto-deployment](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/) and [Hostinger Node.js cron jobs](https://www.hostinger.com/support/how-to-run-cron-jobs-for-node-js-websites-at-hostinger/).

## Docker deployment

This release provides the connected business workflows listed in [implementation status](roadmap.md). Run one application instance against its own persistent SQLite volume. The Caddy service terminates HTTPS and forwards to the private application service. This deployment targets a Docker host with persistent local disks, a public IP, inbound ports 80 and 443, and DNS for a domain you control.

## Launch

1. Clone `https://github.com/Nexzektechnology/nexbizos.git` on the Docker host.
2. Copy `.env.example` to `.env` and set `NEXBIZOS_DOMAIN` to the hostname whose DNS points to that host. Set only the hostname, without a scheme or path.
3. Run `docker compose up -d --build` and check `docker compose ps`. The application must become healthy before the HTTPS proxy starts.
4. Open the configured HTTPS address, create the intended business workspace and sign in. Run an authorized test sale and return, and reconcile stock and finance.
5. Set `NEXBIZOS_ALLOW_REGISTRATION=0` in `.env` when the intended businesses have been created, then run `docker compose up -d`. Existing users can continue to sign in. New workspace registration will display a closed-registration message.

The named `business-data` volume stores accounts, sessions and business records. The source upload excludes the local database. An existing local workspace needs a verified private database transfer if it is to become the hosted workspace. A fresh deployment starts with an empty database and separate accounts.

## Verification and operations

`docker compose ps` shows service health. `docker compose logs --tail=100 app proxy` shows recent startup and proxy messages. `GET /healthz` checks that the application can query its database. The production application requires an exact HTTPS `NEXBIZOS_ORIGIN` and an absolute `NEXBIZOS_DATA_DIR`. It automatically uses secure session cookies. Compose derives the origin from the configured domain, and the image sets the data path to the mounted volume.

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
