# NEXBIZOS

**The Unified Business Operating System**

Your entire business. One intelligent system.

Sell. Manage. Automate. Grow.

NEXBIZOS is the operating system for business from Nexzek Technology. It brings sales, stock, money, customers, people and operations into one platform, with intelligence and automation built around shared business data. The goal is to support businesses from their first sale through operation across many branches.

## Brand kit

- [Brand identity guide](output/pdf/NEXBIZOS-Brand-Identity.pdf) for presentation and handoff.
- [Brand guidelines](docs/branding.md) for logo usage, colour, typography and product naming.
- [Logo and icon assets](brand/assets/) for web, mobile, social and print.
- [Central brand configuration](brand/brand.json) and [design tokens](brand/tokens.css) for application integration.

## Run the application

Install Node.js 24 or newer, then double-click **Start NEXBIZOS.cmd** in this directory. The launcher starts a background server and opens http://127.0.0.1:3100. Choose **Create a workspace**. No package installation is required. Use an individual email and a password of at least 12 characters. Each new workspace gets its own business records and fixed currency. Developers can use `npm start` for a foreground server.

The working release includes login, onboarding, checkout, receipts, partial and full returns, product and customer editing, catalog archiving, stock-count reconciliation, movement history, customer credit, payment collection, purchase drafting and approval, paid goods receipts, expenses, operational tasks, team accounts, reorder recommendations and an activity log. Money is stored in integer minor units and posted through balanced journals. Stock changes and their financial entries commit together. Cashier views exclude purchase costs, inventory values, expenses and private account balances.

The server binds to this computer's loopback address. Data persists in `.data/nexbizos.sqlite`. Stop the server before copying the entire `.data` directory for a cold backup, and keep that backup private because it contains business records and password hashes. Owners can also export the business transaction records from Finance. The JSON export supports inspection and archival. Restoring the database uses the cold backup.

Run `npm run check` for JavaScript syntax validation and `npm test` for the integration suite. This application serves its source directly and has no separate production build step. See [implementation status](docs/roadmap.md) for the remaining capabilities and deployment work.

Browser QA created a separate **QA sample business** with one sample product and sale. Create your own workspace for your business records.

## Android and Windows POS apps

NEXBIZOS includes an Android client and a Windows application launcher with a bundled local server. It also supports browser installation on compatible devices. Checkout supports keyboard-mode barcode scanners, touch controls, cash change and browser-session basket recovery. Receipt configuration includes thermal, A4, A5, Letter and custom paper sizes, margins, typography and business details. See [POS app setup](docs/pos-apps.md) for installation, server connections, printing and build instructions.

## Docker production preparation

The repository includes a non-root Docker image, persistent database and backup volumes, an HTTPS proxy, health checks and GitHub verification. Follow the [deployment guide](docs/deployment.md) to configure your own host and domain. The source repository excludes local accounts, sessions and business data. Hosted operation requires a separate deployment.

## Product foundation

- [Product constitution](docs/product-constitution.md) defines the platform principles, module names and industry configurations.
- [Architecture](docs/architecture.md) defines the proposed shared core and the Autopilot approval model.
- [Roadmap and implementation status](docs/roadmap.md) records the current baseline and the first release milestone.
- [Integration and deployment](docs/integration.md) covers the rebranding of an existing application when its source is available.
- [Name protection](docs/name-protection.md) records the outstanding domain and trademark checks.

This workspace contains a new local application alongside the founding brand and product specifications. The implementation started from the empty repository.
