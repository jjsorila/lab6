# Lab 6 approval workflows

These diagrams show the expected Lab 6 behavior. As in [Lab 5](<Lab 5 Diagram.md>), solid yellow arrows highlight the example path and dashed gray arrows show the alternatives.

In both workflows, n8n waits for the approver to decide in the portal. The portal sends the decision to Inventory-BE. When the workflow resumes, n8n asks Inventory-BE to save the new status before notifying the next person. See the [system architecture](lab_6_system_architecture.md) and [n8n workflow details](lab_6_n8n_approval_workflows.md).

## Purchase order approval

```mermaid
flowchart TD
    Request(["Sales Representative orders GTA6 in the portal"])
    Lookup["Router asks Supplier Agent to check all three suppliers"]
    Stock{"Can one supplier fill the order?"}
    Submit["Router passes the highest-stock supplier to Order Agent"]
    Save["Order Agent calls POST /orders with Idempotency-Key<br/>Inventory-BE saves PENDING_MANAGER"]
    Manager{"n8n notifies Manager<br/>Manager decides in the portal"}
    Quantity{"More than 100 units?"}
    Approved(["Save APPROVED<br/>Notify requesting Sales Rep"])
    Shortage(["Portal explains the shortage<br/>No order created"])
    CFO{"Inventory-BE saves PENDING_CFO<br/>n8n notifies CFO<br/>CFO decides in the portal"}
    Rejected(["Save REJECTED<br/>Notify requesting Sales Rep"])
    CFOApproved(["Save APPROVED<br/>Notify requesting Sales Rep and Manager"])
    CFORejected(["Save REJECTED<br/>Notify requesting Sales Rep and Manager"])

    Request --> Lookup
    Lookup --> Stock
    Stock -->|Yes| Submit
    Submit --> Save
    Save -->|POST /webhook/order-created| Manager
    Manager -->|Approve| Quantity
    Quantity -->|No, 100 or fewer| Approved
    Stock -.->|No| Shortage
    Manager -.->|Reject| Rejected
    Quantity -.->|Yes, 101 or more| CFO
    CFO -.->|Approve| CFOApproved
    CFO -.->|Reject| CFORejected

    linkStyle 0,1,2,3,4,5,6 stroke:#eab308,stroke-width:3px,color:#eab308
    linkStyle 7,8,9,10,11 stroke:#6b7280,stroke-width:1px,stroke-dasharray:5 5
```

The yellow path follows a one-copy GTA6 order. At exactly 100 units, Manager approval still completes the order approval process. At 101 units, it sends the order to the CFO. Stock increases when the goods are received.

## Sales Representative onboarding

```mermaid
flowchart TD
    Submit(["Manager submits a new Sales Representative in the portal"])
    Save["Inventory-BE saves the account as PENDING_APPROVAL"]
    Admin{"n8n notifies Admin<br/>Admin decides in the portal"}
    Active["Inventory-BE sets the account to ACTIVE"]
    Welcome(["Notify Manager and new Sales Representative"])
    Rejected["Inventory-BE sets the account to REJECTED"]
    Declined(["Notify Manager of rejection"])

    Submit --> Save
    Save -->|POST /webhook/user-onboard| Admin
    Admin -->|Approve| Active
    Active --> Welcome
    Admin -.->|Reject| Rejected
    Rejected -.-> Declined

    linkStyle 0,1,2,3 stroke:#eab308,stroke-width:3px,color:#eab308
    linkStyle 4,5 stroke:#6b7280,stroke-width:1px,stroke-dasharray:5 5
```

The Manager submits the account directly through the portal. It stays pending until the Admin decides. Approval activates the account and notifies both people. Rejection closes the request and notifies the Manager.
