# Lab 6 portal and workflow interfaces

| Caller and route | Behavior |
| --- | --- |
| Portal · GET /api/portal/actors and POST /api/portal/session | In local demo mode, list active identities and select one by ID. Return a server session cookie. Clear actor-specific UI data on switching. |
| Order Agent · POST /orders | Forward actor session and Idempotency-Key with verified order fields. Inventory-BE derives requester and returns the persisted order including current status. Reject a different owner’s use of the key without disclosing the order. |
| Portal · GET /api/portal/orders and GET /api/portal/inbox | Return the actor’s orders, assigned actionable requests and personal outcomes. Include record ID, status and relevant quantity or account details. |
| Manager · POST /api/portal/users | Accept name and email, create a Sales Rep in PENDING_APPROVAL and enqueue onboarding. Reject an existing normalized email without creating another request. |
| Approver · POST /api/portal/decisions | Accept the inbox review ID, expected stage and approve/reject. The review identifies its record. Return 202 for an accepted decision pending workflow completion. A matching replay returns its recorded outcome or pending acknowledgement. Wrong role returns 403 and stale or conflicting decisions return 409. |
| Backend worker · POST /webhook/order-created or /webhook/user-onboard | Send the reference guide’s saved-record payload plus a stable event ID. n8n registers the execution with the backend. |
| n8n · POST /internal/reviews/register | Send execution ID and complete resume address with the per-stage review token. Backend validates origin against configured n8n and checks stage ownership. Duplicate registration by the same owner is idempotent. |
| Backend worker · POST to registered stage resume address | Deliver the accepted decision, record ID, expected stage and event ID. Retry early delivery if the Wait node is still starting. |
| n8n · PATCH /orders/{id}/status or /users/{id}/status | Authenticate service credentials, verify execution ownership and accepted decision, and conditionally commit the allowed transition. Identical completed callbacks return success. |

Use service credentials on workflow endpoints and resume webhooks. Keep credential values and resume addresses out of browser responses. The portal submits human decisions through its own session. The backend performs the final transition check even if a client sends an unexpected status.
