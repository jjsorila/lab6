# Lab 6 implementation plan — Purchase approvals and Sales Rep onboarding

**Feature** 002-approval-workflows · **Date** 2026-12-03 · **Status** Both existing approval workflows adopted by Terraform. In-place drift correction verified.

## Summary

Keep the Lab 5 supplier lookup and order submission path. Inventory-BE will return the saved order immediately and deliver its approval request to the existing Docker n8n instance in the background. Approvers will decide in the portal. Inventory-BE will validate each decision, persist the resulting status and make the outcome visible to its recipients. The [feature specification](spec.md) defines the acceptance criteria.

## Technical context and project structure

| Component | Planned change |
| --- | --- |
| inventory-fe · React/Vite | Add a local demo identity selector, My Orders, a role-filtered approval inbox and the Manager’s onboarding form. Refresh on entry, after decisions and while a review is processing. Route a dedicated portal API prefix to Inventory-BE before the existing chat proxy. |
| inventory-manager · Node/Ollama | Preserve specialist routing and stock verification. Carry the server-issued actor session through chat to the Order Agent’s backend request outside model arguments. Include current status in replay confirmations. Scope browser retry keys to the selected Sales Rep. |
| inventory-be · Express/Sequelize/PostgreSQL | Own actor sessions, order and account state, stage decisions, portal notifications and delivery retries. Use database transactions for every change that produces a workflow event. |
| n8n · existing Docker instance | Run the active purchase approval and onboarding workflows, including authenticated webhooks and human approval waits. |
| Terraform · workflow deployment | Declare one resource per workflow. Read nodes and connections from the existing [purchase](../../workflows/order-created.json) and [onboarding](../../workflows/user-onboard.json) definitions. Declare both workflows active and supply the deployment-specific callback base through configuration. |

## Implementation sequence

1. **Prepare storage and identity.** Apply an idempotent additive migration before serving requests. Preserve historical PENDING rows and the existing unique purchase key. Seed four active demo actors, one per role. Selecting an active actor issues an opaque server session in an HttpOnly cookie. Derive role and account status server-side on every action. The selector is explicitly for local demonstration.
2. **Submit and track orders (FR-001, FR-006).** In the existing order creation transaction, save requester, PENDING_MANAGER and a unique workflow-start event. Preserve 201 for first creation, 200 for matching replay and 409 for conflicting reuse. Verify ownership before returning a replay. Show the persisted order and quantity immediately. Keep stock writes in the receiving flow.
3. **Deliver a review request.** A backend worker retries outstanding events across restarts. n8n registers its execution and stage-specific resume address against the saved record before entering its Wait node. Registration makes one inbox item visible. Correlate by record type, ID and stage. Duplicate starts exit when another execution owns the stage.
4. **Decide orders (FR-002, FR-004, FR-005).** A portal click atomically claims the pending stage and queues delivery to its resume address. Display “Decision submitted” while delivery is pending. n8n branches on decision and saved quantity and calls Inventory-BE. The backend verifies the accepted decision and expected stage, then commits status and recipient notifications together. Above 100, Manager approval opens a CFO wait. Use one execution per review stage. Manager and CFO have distinct execution IDs and resume addresses so late deliveries cannot consume the next wait.
5. **Onboard Sales Reps (FR-003).** Manager submission saves a pending Sales Rep and starts the second workflow. Reuse the same inbox and decision mechanism for the Admin stage. Activation enables selection as a demo Sales Rep. Rejection closes the request and informs its Manager.
6. **Terraform ownership (FR-007).** The module pins `kodflow/n8n` 1.6.0 and reads the two repository workflow definitions. Terraform state binds the purchase workflow to `lab6OrderReview1` and the onboarding workflow to `lab6UserReview01`. Both original IDs, active states, production webhook paths and credential references were preserved. The [bootstrap script](../../scripts/install-lab6-n8n.js) prepares credentials on a fresh installation.
7. **Verify deployment ownership (SC-006).** Import produced a clean plan. A temporary purchase workflow rename produced one in-place change. Applying the reviewed plan restored its declared name, and the following plan reported no changes. Use the [quickstart](quickstart.md) to review and deploy future changes from Git and exercise both workflows.

## Constitution check and verification gates

The proposed design preserves specialist ownership, verified supplier facts and the existing application stack. Configure integrations through the root environment and document examples. Separate model-assisted purchasing from deterministic human decisions. Use bounded request timeouts and retry backoff. Persist work before reporting success.

Before completion, run the existing backend Vitest suite with at least 90% statements, branches, functions and lines. Add integration coverage for migration, concurrent claims, replay ownership, interrupted delivery and stock invariance. Verify all five order decision rows, both onboarding outcomes and role visibility in the browser against real n8n. Record observed results and identify fixtures used. These are future verification gates.

## Supporting design

[Design decisions](research.md) · [Data and transitions](data-model.md) · [Portal and workflow interfaces](contracts/approvals.md) · [Validation guide](quickstart.md)
