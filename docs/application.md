# Application operations

## Local installation

Use Node.js 24 or newer. Double-click `Start NEXBIZOS.cmd` to start the background server and open `http://127.0.0.1:3100`. The launcher checks for an existing instance before starting another. Startup logs are stored in `.data/server-output.log` and `.data/server-error.log`. Run the launcher again after restarting Windows. Developers can run `npm start` in a terminal for a foreground server. `PORT` selects another port for that foreground invocation. `NEXBIZOS_DATA_DIR` selects the directory containing the persistent SQLite database. Keep this directory stable between starts. The application creates its schema automatically on first start.

## Records and controls

Business registration creates a tenant and its owner. Users added by that owner share the tenant. Owners manage members and approve purchases. Managers can create and edit products, purchasing drafts, receipts, expenses and tasks, and reconcile stock counts. Cashiers can create and update customers, create sales and collect payments. Cashiers can read operational sales and stock records within their tenant. Their API responses exclude product costs, inventory values, supplier purchasing records, expenses and private ledger balances. Owner access is required for the complete JSON export. Actor permissions and tenant scope are checked on every write.

The stock count is the sum of recorded movements. Inventory value is allocated proportionally using integer minor units, with the remaining value allocated on the last unit sold. Each sale, return and purchase receipt commits its records, movements, journal and audit entries within one database transaction. Request keys prevent duplicate writes when a request is repeated with the same body and key. Duplicate keys with different requests are rejected.

Purchasing currently assumes payment at goods receipt. Returns can cover any remaining quantity on a sale. Each return reduces the unpaid balance first, then records a refund for the excess. The receipt shows the original and net totals, returned quantities, refunded cash and return history. Inventory cost is allocated from the remaining sold cost so repeated partial returns reconcile exactly. Existing full-return transactions remain readable. Confirm the physical return and the displayed refund before recording it. Supplier credit requires a further workflow.

Product edits apply to future sales. Stored sales retain the original item name and price. Archiving a product removes it from checkout while preserving stock and history. Stock counts record the physical quantity, reason and a matching inventory adjustment journal. Stale stock counts and record edits are rejected for review against the latest state.

## Recovery and verification

Stop the server and copy the `.data` directory to a protected backup location. To restore, stop the server and restore that saved directory to the configured data path, then restart and verify balances and stock. The database also contains account records and sessions. Restrict access to backups accordingly.

`npm run check` validates the server and browser JavaScript syntax. `npm test` runs the integration workflow against a separate temporary database. Tests create and remove their own fixtures. The browser check used a separate sample tenant in the local application, then signed out.

## Hosting status

The local release runs on this computer. The [Docker deployment](deployment.md) supplies persistent database storage, an HTTPS reverse proxy, health checks and backup verification. Production requires `NODE_ENV=production` and the exact HTTPS `NEXBIZOS_ORIGIN`. Secure cookies are automatic in production. Live hosting is pending configuration of the Docker host and domain.
