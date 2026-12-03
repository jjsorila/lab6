# Lab 6 validation guide

Start with the existing root environment, PostgreSQL, Ollama and the existing Docker n8n instance. Use a dedicated test database and fixture catalogs. Record the installed n8n version and workflow names during verification.

1. Run `npm start` to apply the additive migration and start all application services from the repository root. Verify that a pre-existing PENDING order retains its original status.
2. Open the n8n editor at `http://localhost:5678`. Confirm that **Lab 6 purchase approval** and **Lab 6 Sales Rep onboarding** are active. Follow the Terraform setup below on a new machine.
3. Select the Sales Rep and request one GTA6 order. Confirm the saved number immediately, then revisit My Orders. Retry the same purchase and check for one order and one Manager request. A stock inquiry or insufficient-stock request should create neither.
4. For a manual threshold demo, start the app with `npm start -- --approval-demo`. This gives Vanguard 150 units of GTA6 in memory for this run. Use `Order 100 copies of GTA6` and `Order 101 copies of GTA6` as the Sales Rep. Run every decision-table row in the [spec](spec.md) using separate orders. Check the exact recipients after each decision, including Manager rejection of a large order. Compare stock before and after.
5. As Manager, submit two distinct new Sales Reps. As Admin, approve one and reject the other. Verify who receives each outcome and that only the approved representative can act.
6. Try an early CFO decision, concurrent clicks and selecting one of two pending orders. Interrupt webhook delivery in the test configuration, restore it and verify recovery without resubmission. Repeat with a dropped response after a successful callback.
7. With port 4001 free for the isolated verification backend, run `node --env-file=.env scripts/verify-lab6.js` for API-to-n8n checks or `node --env-file=.env scripts/verify-lab6-browser.js` for the Chrome walkthrough. Both create and remove their own database schema. The browser walkthrough supplies 150 units of GTA6 from Vanguard in memory.
8. Run `npm run test:coverage` and the frontend build. Record coverage and browser outcomes separately. Restore test configuration and close only verification processes started for the run.

## Terraform workflow management

Run the commands below from the project root. Install Terraform CLI (1.5 or newer, below 2.0), Node.js and Docker Desktop on the target machine. The provider lock includes Windows x64 and Apple Silicon macOS.

1. Copy `.env.terraform.example` to `.env.terraform` and enter an API key issued by the target n8n instance. The same launcher reads this file on Windows and macOS. The gitignored key file is local to each machine. The separate `.lab6-workflow-key` authenticates application webhooks.
2. Initialize and validate the module:

   ```sh
   npm run tf -- init
   npm run tf -- validate
   ```

3. **Moving the existing n8n instance to a Mac:** restore its persistent n8n data, encryption key and matching application webhook key securely. Carry the Terraform state securely if available. If state is absent and the two original Lab 6 workflow IDs are present, run `npm run tf -- adopt` to bind those existing IDs. Use one active state for an instance.
4. **Starting with an empty n8n instance:** set up the n8n owner and API key, then run `node scripts/install-lab6-n8n.js` to prepare the webhook credential. Start with empty Terraform state for that instance and skip adoption. Terraform will propose creating two workflows. Their IDs are assigned by n8n.
5. Review and deploy workflow changes:

   ```sh
   npm run tf -- plan "-out=workflow.tfplan"
   npm run tf -- apply workflow.tfplan
   npm run tf -- plan
   ```

   The final plan should report **No changes**. For routine edits, update the JSON under `workflows/` or the declarations under `terraform/`, review the change in Git and deploy the reviewed plan. Preserve the provider lock file in version control. Keep API keys, state and saved plan files private.

The default callback origin is `http://host.docker.internal:4001` for Docker Desktop. Set `TF_VAR_callback_origin` in the local Terraform environment file to override it. The web portal and backend still handle each actual approval without running Terraform.
