# Application operations

## Local installation

Use Node.js 24 or newer. Double-click `Start NEXBIZOS.cmd` to start the background server and open `http://127.0.0.1:3100`. The launcher checks for an existing instance before starting another. Startup logs are stored in `.data/server-output.log` and `.data/server-error.log`. Run the launcher again after restarting Windows. Developers can run `npm start` in a terminal for a foreground server. `PORT` selects another port for that foreground invocation. `NEXBIZOS_DATA_DIR` selects the directory containing the persistent SQLite database. Keep this directory stable between starts. The application creates its schema automatically on first start.

## Records and controls

Business registration creates a tenant and its owner. Users added by that owner share the tenant. Owners manage members and approve purchases. Managers can create products, purchasing drafts, receipts, expenses and tasks. Cashiers can create customers and sales and collect payments. All members can currently read their tenant's operational records. Owner access is required for the complete JSON export. Actor permissions and tenant scope are checked on every write.

The stock count is the sum of recorded movements. Inventory value is allocated proportionally using integer minor units, with the remaining value allocated on the last unit sold. Each sale, return and purchase receipt commits its records, movements, journal and audit entries within one database transaction. Request keys prevent duplicate writes when a request is repeated with the same body and key. Duplicate keys with different requests are rejected.

Purchasing currently assumes payment at goods receipt. A full-sale return restores every item and reverses the revenue and inventory cost. A credit-sale return also reverses received customer payments and the outstanding balance. Confirm the physical return and refund before recording it. Partial returns and supplier credit require further workflows.

## Recovery and verification

Stop the server and copy the `.data` directory to a protected backup location. To restore, stop the server and restore that saved directory to the configured data path, then restart and verify balances and stock. The database also contains account records and sessions. Restrict access to backups accordingly.

`npm run check` validates the server and browser JavaScript syntax. `npm test` runs the integration workflow against a separate temporary database. Tests create and remove their own fixtures. The browser check used a separate sample tenant in the local application, then signed out.

## Hosting status

The local release runs on this computer. The [Docker deployment](deployment.md) supplies persistent database storage, an HTTPS reverse proxy, health checks and backup verification. Production requires `NODE_ENV=production` and the exact HTTPS `NEXBIZOS_ORIGIN`. Secure cookies are automatic in production. Live hosting is pending configuration of the Docker host and domain.
