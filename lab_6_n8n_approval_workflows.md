# Lab 6: n8n Approval Workflows

This document outlines the two deterministic approval workflows handled by **n8n** for Lab 6. Both workflows are triggered by `Inventory-BE` via webhooks so that the AI agents do not have to wait for human input.

## 1. Purchase Order Approval Workflow (Manager & CFO)

Triggered when `Inventory-BE` saves a new purchase order with status `PENDING_MANAGER`.

```mermaid
flowchart LR
    A["Webhook Trigger<br/>POST /webhook/order-created"] --> B["Notify Manager<br/>(Portal / Email)"]
    B --> C["Wait for Manager<br/>(Resume Webhook)"]
    C --> D{"Manager<br/>Approved?"}

    D -->|"No (Rejected)"| R1["HTTP Request<br/>PATCH /orders/{id}/status<br/>(status: REJECTED)"]
    R1 --> N1["Notify Sales Rep<br/>(Rejected)"]

    D -->|"Yes"| E{"Quantity > 100?"}

    E -->|"No (<= 100)"| F["HTTP Request<br/>PATCH /orders/{id}/status<br/>(status: APPROVED)"]
    F --> N2["Notify Sales Rep<br/>(Approved)"]

    E -->|"Yes (> 100)"| G["HTTP Request<br/>PATCH /orders/{id}/status<br/>(status: PENDING_CFO)"]
    G --> H["Notify CFO<br/>(Portal / Email)"]
    H --> I["Wait for CFO<br/>(Resume Webhook)"]
    I --> J{"CFO<br/>Approved?"}

    J -->|"Yes"| K["HTTP Request<br/>PATCH /orders/{id}/status<br/>(status: APPROVED)"]
    K --> N3["Notify Sales Rep & Manager<br/>(Approved)"]

    J -->|"No (Rejected)"| R2["HTTP Request<br/>PATCH /orders/{id}/status<br/>(status: REJECTED)"]
    R2 --> N4["Notify Sales Rep & Manager<br/>(Rejected by CFO)"]
```

### Node Breakdown

1. **Webhook Trigger (`POST /webhook/order-created`):** Receives `order_id`, `item_name`, `supplier_name`, `quantity`, and `requested_by` from `Inventory-BE`.
2. **Notify & Wait for Manager:** Sends an alert to the **Manager** and pauses until they click **Approve** or **Reject** in the `Inventory Web Portal`.
3. **IF Node (`Manager Approved?`):** If rejected, updates the order to `REJECTED` and notifies the Sales Rep.
4. **IF Node (`Quantity > 100?`):**
   * **$\le 100$ items:** Immediately calls `PATCH /orders/{id}/status` with `APPROVED` and notifies the Sales Rep.
   * **$> 100$ items:** Updates status to `PENDING_CFO`, notifies the **CFO**, and pauses until the CFO submits their decision.
5. **IF Node (`CFO Approved?`):** Updates the final status to `APPROVED` or `REJECTED` in `Inventory-BE` and notifies both the Sales Rep and Manager.

## 2. Sales Rep Onboarding Workflow (Admin)

Triggered when a **Manager** submits a new Sales Representative through the `Inventory Web Portal` (bypassing Ollama) and `Inventory-BE` saves the account as `PENDING_APPROVAL`.

```mermaid
flowchart LR
    A["Webhook Trigger<br/>POST /webhook/user-onboard"] --> B["Notify Admin<br/>(Portal / Email)"]
    B --> C["Wait for Approval<br/>(Resume Webhook)"]
    C --> D{"Decision?"}
    D -->|"Approved"| E["HTTP Request<br/>PATCH /users/{id}/status<br/>(status: ACTIVE)"]
    D -->|"Rejected"| F["HTTP Request<br/>PATCH /users/{id}/status<br/>(status: REJECTED)"]
    E --> G["Notify Manager &<br/>New Sales Rep"]
    F --> H["Notify Manager<br/>(Onboarding Rejected)"]
```

## Sample Webhook Payloads

### Order Approval Trigger (`Inventory-BE` $\rightarrow$ `n8n`)

```json
{
  "order_id": 101,
  "item_name": "GTA6",
  "supplier_name": "Supplier 2",
  "quantity": 150,
  "status": "PENDING_MANAGER",
  "requested_by": "sales_rep_01"
}
```

### Onboarding Trigger (`Inventory-BE` $\rightarrow$ `n8n`)

```json
{
  "user_id": 42,
  "full_name": "Juan Dela Cruz",
  "email": "juan@company.com",
  "role": "SALES_REP",
  "status": "PENDING_APPROVAL",
  "submitted_by": "manager_01"
}
```