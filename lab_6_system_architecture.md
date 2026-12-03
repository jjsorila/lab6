# Lab 6: Multi-Agent System Architecture (with n8n Approval Workflows)

## Architecture Diagram

```mermaid
flowchart TD
    %% Actors
    subgraph Actors["Actors"]
        SalesRep(["Sales Representative"])
        Manager(["Manager"])
        CFO(["CFO"])
        Admin(["Admin"])
    end

    Portal["Inventory Web Portal<br/>(Generates idempotency_key)"]

    %% AI Layer
    subgraph Ollama["Ollama (Multi-Agent Layer)"]
        Router["Router Agent<br/>(Orchestrator - qwen3:4b)"]
        FAQ["FAQ Agent (SLM)"]
        Report["Report Agent (SLM)"]
        Supplier["Supplier Agent<br/>(qwen2.5:3b)"]
        Inventory["Inventory Agent (SLM)"]
        Order["Order Agent<br/>(llama3.2:3b)"]
    end

    DocStorage[("Document Storage<br/>(Local folder or RustFS)")]

    %% Suppliers
    Sup1["Supplier 1 (API)"]
    Sup2["Supplier 2 (API)"]
    Sup3["Supplier 3 (API)"]

    %% Backend & Workflow Layer
    BE["Inventory-BE (API)<br/>(/orders, /inventory, /users)<br/>Idempotency & State Check"]
    N8N["n8n Workflow Engine<br/>(Approval Routing:<br/> <= 100: Manager | > 100: Manager -> CFO<br/>Onboarding: Admin)"]
    DB[("Inventory DB<br/>(stock, orders, users)<br/>UNIQUE idempotency_key")]

    %% 1. Order Creation Flow (AI-Assisted)
    %% Link 0 (Active)
    SalesRep -->|"1. Create order for GTA6<br/>(most stock)"| Portal
    %% Link 1 (Active)
    Portal -->|"2. Send prompt +<br/>idempotency_key"| Router

    %% Link 2 (Active)
    Router -->|"3. Find top supplier"| Supplier
    %% Links 3, 4, 5 (Active)
    Supplier -->|"4. Query stock"| Sup1
    Supplier -->|"4. Query stock"| Sup2
    Supplier -->|"4. Query stock"| Sup3

    %% Link 6 (Active)
    Router -->|"5. Create order +<br/>idempotency_key"| Order
    %% Link 7 (Active)
    Order -->|"6. POST /orders<br/>(Idempotency-Key)"| BE

    %% Other AI Agents
    %% Links 8, 9, 10, 11, 12, 13, 14 (Inactive)
    Router -.-> FAQ
    FAQ -.-> DocStorage
    Router -.-> Report
    Report -.-> Supplier
    Report -.-> Inventory
    Router -.-> Inventory
    Inventory -.->|"Adjust stock"| BE

    %% 2. Persistence & Approval Trigger
    %% Link 15 (Active)
    BE -->|"7. Check key & save<br/>(PENDING_MANAGER)"| DB
    %% Link 16 (Active)
    BE -->|"8. Trigger approval<br/>workflow"| N8N

    %% 3. Deterministic Approval & Onboarding Flows (Bypass Ollama)
    %% Links 17, 18, 19, 20, 21 (Secondary / Human-in-the-Loop)
    Manager -->|"Approve orders (<= 100 or Step 1)<br/>/ Onboard Sales Rep"| Portal
    CFO -->|"Approve orders (> 100, Step 2)"| Portal
    Admin -->|"Approve New Sales Rep"| Portal

    Portal -->|"Direct API calls:<br/>Approvals & Onboarding<br/>(Bypasses Ollama)"| BE
    N8N -.->|"Notify next approver<br/>(Manager / CFO / Admin)"| Portal
    %% Link 22 (Active)
    N8N -->|"9. Update order/user status<br/>(PENDING_CFO / APPROVED / ACTIVE)"| BE

    %% === Yellow Styling for Active Order Trace (Steps 1-9) ===
    linkStyle 0,1,2,3,4,5,6,7,15,16,22 stroke:#eab308,stroke-width:3px,color:#eab308

    %% === Subtle Styling for Inactive / Secondary Paths ===
    linkStyle 8,9,10,11,12,13,14,17,18,19,20,21 stroke:#6b7280,stroke-width:1px,stroke-dasharray: 5 5
```

## Key Architectural Improvements

* **2-Step Conditional Approval via n8n:** Keeps the architecture lightweight while fulfilling the Lab 6 requirement: orders of $\le 100$ items only need **Manager** approval, while orders $> 100$ items require **Manager** approval first, followed by **CFO** approval.
* **Clean Notification Routing:** Instead of looping arrows from `n8n` back to every actor individually, `n8n` pushes approval notifications to the `Inventory Web Portal`, keeping the diagram readable.
* **API-Driven Ordering & Idempotency:** The `Order Agent` calls `POST /orders` on `Inventory-BE` with an `Idempotency-Key` instead of writing directly to `Inventory DB`, preventing duplicate orders on retries.
* **Direct Portal-to-Backend for CRUD & Approvals:** Manager/CFO order approvals, Sales Rep onboarding, and Admin approvals bypass `Ollama` and call `Inventory-BE` directly from the `Inventory Web Portal`.

## Role & Approval Rules

* **Sales Representative:** Submits order requests via the `Inventory Web Portal` (processed by the AI agents).
* **Manager:**
  * Approves purchase orders of $\le 100$ items (final approval).
  * Provides **Step 1** approval for purchase orders $> 100$ items.
  * Initiates onboarding for new Sales Representatives.
* **CFO:** Provides **Step 2 (final)** approval for purchase orders $> 100$ items *after* the Manager approves.
* **Admin:** Approves newly onboarded Sales Representatives.

## Order Status Lifecycle

* **Orders $\le 100$ items:** `PENDING_MANAGER` $\rightarrow$ `APPROVED` (or `REJECTED`)
* **Orders $> 100$ items:** `PENDING_MANAGER` $\rightarrow$ `PENDING_CFO` $\rightarrow$ `APPROVED` (or `REJECTED`)

## Model Assignments

* **Router Agent (`qwen3:4b`):** Orchestrates multi-step planning and delegation.
* **Supplier Agent (`qwen2.5:3b`):** Fast, lightweight read-only stock queries across Supplier 1–3 APIs.
* **Order Agent (`llama3.2:3b`):** Handles tool calling to send `POST /orders` payloads with the `Idempotency-Key` to `Inventory-BE`.