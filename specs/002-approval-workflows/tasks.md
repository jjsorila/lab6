# Lab 6 implementation
- [x] T001 Add durable review stages, demo actors and atomic order creation.
- [x] T002 Wire session-aware chat, portal views and both approval workflows.
- [x] T003 Verify transition rules, frontend build and regression tests.
- [x] T004 Deploy workflows and verify the live acceptance scenarios.
- [x] T005 Adopt both original workflow IDs into Terraform, lock the provider for Windows and Apple Silicon, and verify SC-006. Terraform detected one out-of-band rename and restored it in place. The following plan reported no changes.

## Verification results

- All 177 automated tests passed. Backend coverage was 96.03% statements, 91.96% branches, 97.10% functions and 97.97% lines. The production frontend build passed.
- Chrome submitted four GTA6 orders through Ollama with an isolated 150-unit supplier fixture. Manager approval finalized 100 units, Manager rejection finalized 99, and the CFO approved 101 and rejected 102 after Manager approval.
- Chrome verified Admin approval and rejection of separate onboarding requests. Live API checks against Docker n8n 3.4.2 verified recipients, duplicate submission, interrupted delivery recovery, unchanged inventory and preservation of historical PENDING orders.
- Test data lived in temporary PostgreSQL schemas. The normal portal startup was checked separately with all four demo roles available.
