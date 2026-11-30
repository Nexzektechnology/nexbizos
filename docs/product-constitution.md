# NEXBIZOS product constitution

NEXBIZOS gives businesses one platform for their operating lifecycle. A business should be able to make a sale, see stock and cash move, understand the impact and act on the next thing that needs attention with shared records and permissions.

## Operating principles

1. **One platform.** Modules share business identity, locations, permissions, master records and auditable workflows. Industry editions configure the same core.
2. **Business data belongs to the tenant.** Carry tenant and location scope through every read, write, search, file, export, integration and job. Enforce scope and permissions on the server.
3. **Money and stock must reconcile.** Preserve an auditable trail from source transactions to accounting and stock movements. Record reversals and adjustments explicitly. Use idempotent writes for retryable operations.
4. **Intelligence must be grounded and accountable.** Present metrics with source and scope, prepare reviewable drafts, require approval for consequential actions and report only confirmed execution.
5. **Growth should preserve continuity.** A business can add modules, people and locations while keeping the history and controls it already relies on. Make the primary workflows responsive and accessible.

## Product ecosystem

| Module | Intended scope |
| --- | --- |
| NexBizOS Commerce | Point of sale, store, orders and returns |
| NexBizOS Inventory | Stock, warehouses, transfers, counts and adjustments |
| NexBizOS Finance | Accounting, cash flow, receivables and reconciliation |
| NexBizOS Customers | Customer records, history and loyalty |
| NexBizOS People | People records, teams, HR and payroll |
| NexBizOS Operations | Operational tasks, workflows and cross-module approvals |
| NexBizOS Intelligence | Analytics, explanations and grounded recommendations |
| NexBizOS Automation | Rules, schedules and approved business actions |
| NexBizOS Procurement | Suppliers, purchase orders and goods receipts |
| NexBizOS Marketing | Segments, campaign drafts and consent-aware outreach |
| NexBizOS Logistics | Fulfilment, deliveries and shipment status |
| NexBizOS Workforce | Shifts, attendance and staffing coverage |
| NexBizOS Enterprise | Multi-entity governance, controls and consolidated visibility |

Operations coordinates workflows across modules. Procurement owns the supplier purchasing workflow. People owns employee records. Workforce uses those records for scheduling and timekeeping. Enterprise extends governance across eligible entities. Autopilot brings Intelligence recommendations and Automation execution together through the approval model.

## Industry configurations

Use the `NexBizOS <Edition>` naming pattern. An edition can set default modules, terminology, roles, reports and permitted workflow settings while sharing the platform core.

- Retail, Fashion, Supermarket, Restaurant and Pharmacy
- Electronics, Building Materials, Manufacturing and Distribution
- Hospitality, Professional Services, Salon and Spa, and Auto Workshop
- Construction, Agriculture, Bakery, Education, Healthcare, Real Estate and Events

Enterprise is a cross-industry capability tier. Services can be used as a broad grouping where content covers several service industries. Validate specialised and regulated workflows for their target markets before release.

## Release standard

Demonstrate every advertised capability on the normal product entry point with an authorized test tenant. Verify tenant isolation, role enforcement, financial reconciliation, stock integrity and the handling of failed and retried operations. Attach the evidence to the [implementation status](roadmap.md).
