# NEXBIZOS roadmap and implementation status

## Current baseline

| Area | Status |
| --- | --- |
| Product name, positioning and voice | Documented from the approved brief |
| Logo, wordmark, icons, palette and brand configuration | Supplied in the brand kit |
| Constitution, architecture and module map | Founding specifications documented |
| Application | New Node.js 24 and SQLite implementation, served locally with persistent records |
| Commerce | Product basket, checkout, cash and credit sales, receipts and full-sale returns |
| Inventory | Opening stock, movement-derived balances, reorder levels, paid purchase receipts and exact inventory value allocation |
| Customers | Shared records, purchase history, credit balances and payment collection |
| Finance | Balanced transaction journals, cash movement, receivables, recorded costs, expenses and owner JSON export |
| Procurement | Supplier named on each draft, owner approval and goods receipt with cash payment |
| Operations | Operational tasks with completion and due dates |
| Team | Individual logins, owner/manager/cashier write permissions, password changes and owner-controlled member deactivation |
| Intelligence | Deterministic stock reorder recommendations, customer balances and draft purchase creation |
| Verification | Automated transaction and access checks passed. Browser onboarding and checkout passed. Mobile, tablet and desktop layouts reviewed |
| Product domain, support and trademark clearance | Pending verification or commissioning |
| Production preparation | Docker image, persistent Compose volumes, Caddy HTTPS, health endpoint, production origin enforcement and GitHub CI |
| Database backups | Consistent live backup command with integrity verification |

## First milestone

The first working local release is implemented. Start with `npm start` and use **Create a workspace**. The automated suite checks atomic sales and stock movement, repeated requests, overpayments, returns, weighted purchase valuation, approval enforcement, cashier restrictions, tenant isolation, exports and restart persistence. Syntax checks pass. The dependency-free application has no transpilation or build stage.

## Next product milestone

Extend the working sale-to-stock-to-cash foundation with multiple locations, stock transfers, partial returns, tax configuration, supplier payables, bank reconciliation and externally connected payment methods. Add account recovery, granular read permissions and production monitoring. The Docker preparation supports an initial controlled release on the selected host after DNS, HTTPS, off-host backups and the external smoke test are verified.

The current intelligence uses transparent rules against recorded business data. External messaging, campaign execution, language-model integration, scheduled automation, ecommerce storefronts, payroll, HR, attendance, logistics, multi-entity consolidation and industry-specific workflows remain future implementation milestones. The formal brand modules describe the product direction. Each capability needs its own complete workflow and verification before it is advertised as available.
