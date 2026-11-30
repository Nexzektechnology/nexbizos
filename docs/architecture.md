# NEXBIZOS architecture

This is the proposed architecture contract for the product foundation. Reconcile it with the existing application's design when the source is available.

## Shared platform core

The tenant represents the business account. Business entities and locations sit within the tenant. Membership and role assignments specify what each actor can do and where. Shared identifiers connect customers, items, suppliers, orders, invoices, stock movements and audit entries across modules. Module entitlements control availability. Authorization determines permitted access to individual operations and records.

Resolve the actor and allowed scopes at the server boundary. Carry a verified tenant context through storage access, search indexes, background jobs, caches, files and exports. Every lookup using a record or location identifier must also enforce that context. Keep authorization aligned across API, mobile, web and background execution paths.

## Transactions and integrations

Commerce owns the sale lifecycle, Inventory owns stock movements, and Finance owns financial postings. Use shared transaction boundaries where available. Across independent boundaries, record the business change and its outgoing event durably, and make consumers idempotent. Carry tenant, correlation and operation identifiers so reconciliation can trace a sale through stock and finance. Persist currency and monetary precision explicitly. Use linked, auditable adjustments and reversals.

When an external provider returns an unknown result, record it as pending reconciliation and check provider state before retriggering the operation. A user-visible action can show completion once its effect is confirmed. Audit records should capture the actor, scope, target, event time, state change, and result with access controls and appropriate retention.

## Industry configuration

Use tenant-scoped configuration to select modules, defaults, forms, workflow rules and vocabulary. A feature that serves several editions should live in the relevant domain module. Keep industry-specific extensions bounded so their data, permission checks and lifecycle are explicit.

## NEXBIZOS AUTOPILOT

**Read → Analyse → Recommend → Draft → Approve → Execute**

| Stage | Required behaviour |
| --- | --- |
| Read | Retrieve only records the actor can access. Retain source and scope. Apply the same restrictions to generated summaries and citations. |
| Analyse | Compute metrics from trusted data and attach unit, date range, comparison basis and freshness. Express insufficient data and uncertainty when applicable. |
| Recommend | Explain the evidence, why it matters and the likely impact of the proposed action. |
| Draft | Save a reviewable draft for the purchase order, campaign, report, task or reminder, with the exact affected records and proposed effect. Creating a draft leaves external and operational effects pending. |
| Approve | Require a currently authorized approver for consequential actions. Bind the approval to the tenant, exact draft revision and permitted scope. Invalidate it after a material edit. |
| Execute | Re-check authorization and relevant data at execution time. Consume the approval atomically and use a durable operation identifier to prevent duplicate effects. Record confirmed success, failure or an unresolved outcome. |

A consequential operation includes sending a customer message, posting a financial or stock change, committing spend or exposing records to new recipients. Apply approval to rules with consequential effects through an explicitly authorized and bounded policy, with review for actions outside its limits. Retain a permissioned audit history of the recommendation, draft revision, reviewer, decision, execution attempt and result. Make missing data, failed execution and uncertain provider outcomes visible.
