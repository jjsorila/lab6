# Lab 6 feature specification — Purchase approvals and Sales Rep onboarding

**Feature** 002-approval-workflows · **Created** 2026-12-03 · **Status** Draft

Lab 6 extends the Lab 5 purchase flow. A Sales Representative can submit an order, see its number and pending status, and leave the portal while a Manager reviews it. Larger orders also need the CFO’s decision. In a separate workflow, a Manager can submit a new Sales Representative account for Admin approval.

Design references: [system architecture](../../lab_6_system_architecture.md), [n8n approval workflows](../../lab_6_n8n_approval_workflows.md), and [visual walkthrough](<../../Lab 6 Approval Diagrams.md>).

## User Scenarios & Testing

### 1. Submit and track a purchase order (P1)

A Sales Rep needs confirmation that the order was saved before a human approves it. Test this independently by submitting an explicit one-copy GTA6 order against three known supplier catalogs.

1. Given an eligible supplier, when the rep submits the order, the portal displays the order number, game, quantity, highest-stock supplier and `PENDING_MANAGER`. The Manager receives a review request.
2. Given a saved order, when the rep retries the same submission, the same order number and current status are returned. The Manager has one actionable request.
3. Given a stock inquiry or an order that no single supplier can fill, the rep receives the stock answer or shortage explanation. Both the order count and approval request count stay unchanged.

### 2. Decide a purchase order (P1)

A Manager reviews every new order. A CFO reviews orders above 100 units after Manager approval. Test each row independently with an order already at the stated stage and enough supplier stock for its quantity.

| Given | When | Saved status | Who receives the next notification |
| --- | --- | --- | --- |
| 100 units, `PENDING_MANAGER` | Manager approves | `APPROVED` | Requesting Sales Rep |
| 101 units, `PENDING_MANAGER` | Manager approves | `PENDING_CFO` | CFO receives a review request |
| Any quantity, `PENDING_MANAGER` | Manager rejects | `REJECTED` | Requesting Sales Rep only |
| `PENDING_CFO` | CFO approves | `APPROVED` | Requesting Sales Rep and Manager |
| `PENDING_CFO` | CFO rejects | `REJECTED` | Requesting Sales Rep and Manager |

### 3. Onboard a Sales Representative (P2)

A Manager requests an account and an Admin decides whether to activate it. Test with a new representative for each outcome.

1. When a Manager submits the representative’s name and email, the account enters `PENDING_APPROVAL` and the Admin receives a review request.
2. When the Admin approves the pending account, it becomes `ACTIVE`. The submitting Manager and new Sales Rep receive the outcome.
3. When the Admin rejects the pending account, it becomes `REJECTED`. The submitting Manager receives the outcome and the account remains inactive.

### Edge cases

- If two orders await review, deciding one changes only that order. A CFO decision submitted before Manager approval leaves the order at `PENDING_MANAGER`.
- Repeated or competing decisions for the same stage yield one accepted transition and one set of notifications. A stale action cannot reopen a completed order or account.
- If delivery is interrupted after a record is saved, the request remains recoverable. Once delivery succeeds, the intended approver has one actionable request for the saved record.

## Requirements

### Functional requirements

- **FR-001** Preserve Lab 5 supplier selection and retry behavior. Only a successfully saved new purchase order starts Manager review. Return the saved order confirmation without waiting for a decision.
- **FR-002** Apply the order decision table to the requested unit quantity. A Manager can finalize approval for 100 units or fewer. Above 100, only the CFO can finalize approval after the Manager approves.
- **FR-003** Accept onboarding submissions from a Manager. Only an Admin can decide a pending Sales Rep account. The account becomes eligible to act as a Sales Rep upon activation.
- **FR-004** Accept a decision only from the role responsible for the selected record’s current stage. Approvers use the portal directly and human decisions require no AI interpretation.
- **FR-005** Save each transition before notifying the recipients named in its scenario. Preserve the stage across retries and interrupted delivery.
- **FR-006** Keep purchase authorization separate from receiving goods. Creating, approving or rejecting an order leaves inventory quantities unchanged.
- **FR-007** The Terraform configuration in Git and the workflow definitions it references must be the single source of truth for both n8n workflows. Developers must review workflow changes in Git and deploy them through Terraform.

### Key entities

- **Purchase order** — order number, requester, game, supplier, unit quantity and current approval status.
- **Sales Rep account request** — representative’s identity, submitting Manager and current account status.
- **Approval request** — the record awaiting a decision, its pending stage and the role responsible for it.

## Success Criteria

- **SC-001** All five rows of the order decision table produce the stated status and recipients. The order for 100 units generates zero CFO requests. The approved first stage for 101 units generates one.
- **SC-002** Both onboarding outcomes produce the specified account status and notify the listed recipients. Only the approved account can act as a Sales Rep.
- **SC-003** Replaying a submission yields one order number. Repeating a decision, acting out of turn or deciding a different record causes zero unintended transitions or duplicate review requests.
- **SC-004** The requester can leave after confirmation and later see the saved outcome. Stock counts before submission and after the final decision match for every purchase scenario.
- **SC-005** After interrupted delivery recovers, the approver can complete the original request without the submitter placing another order or creating another account.
- **SC-006** After Terraform adopts the two existing workflows, both retain their original IDs, remain active, and a fresh `terraform plan` reports no changes. If a managed workflow name is changed in n8n, the next plan proposes restoring the name declared in Git. Applying the reviewed plan restores it, and the following plan reports no changes.

## Assumptions

- The portal is the required notification surface for the lab. Email delivery is optional.
- Approval starts for newly submitted Lab 6 records. Historical Lab 5 orders retain their existing status.
- Acceptance checks use identifiable Sales Rep, Manager, CFO and Admin actors. Account sign-in or demo identity selection is a planning decision. Boundary tests use a supplier fixture with at least 101 units of one game.
