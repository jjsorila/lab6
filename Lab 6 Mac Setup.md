# Lab 6 setup on macOS

**Your current Mac:** Terraform created both workflows in your Podman n8n instance. A second plan reported **No changes. Your infrastructure matches the configuration.** Skip workflow setup on this Mac. With PostgreSQL, Ollama and n8n running, go to [Start the whole project](#start-the-whole-project).

## One-time setup on a fresh Mac

Run these commands in Terminal from the transferred `lab6` folder. Use Node.js 22.12 or newer.

### 1. Check Podman and Terraform

Run `podman ps`. Look for the container named `n8n` with status **Up** and port **5678**. Open [n8n on your Mac](http://localhost:5678).

If you need to install Terraform, use Homebrew:

```sh
brew tap hashicorp/tap
brew install hashicorp/tap/terraform
terraform version
```

### 2. Prepare the project

```sh
npm ci
cp -n .env.example .env
cp -n .env.terraform.example .env.terraform
```

In `.env`, set `DATABASE_URL` to your Mac’s PostgreSQL connection URL for `inventory_db`. For Podman, set `CONTAINER_ENGINE=podman` and `N8N_CONTAINER=n8n` in that same file.

In `.env.terraform`, enter your own n8n API key and save these addresses before planning:

```dotenv
N8N_API_KEY=your_key_here
TF_VAR_n8n_url=http://localhost:5678
TF_VAR_callback_origin=http://host.containers.internal:4001
```

The first address lets Terraform reach n8n from your Mac. The callback address lets n8n reach the inventory backend from inside Podman. Saving it here makes each Terraform run use the same value.

```sh
npm run setup:db
npm run tf -- init
```

### 3. Deploy both workflows once

For a fresh n8n instance with neither Lab 6 workflow, use fresh Terraform state. Prepare the application webhook credential in the running container:

```sh
node scripts/install-lab6-n8n.js
```

Expect **Prepared the Lab 6 webhook credential.** If an older transferred script reports a missing Docker socket, copy the [Podman-compatible setup script](scripts/install-lab6-n8n.js) from the updated project and retry.

Preview the deployment:

```sh
npm run tf -- plan "-out=workflow.tfplan"
```

When the summary reads **2 to add, 0 to change, 0 to destroy**, apply that saved plan and check again:

```sh
npm run tf -- apply workflow.tfplan
npm run tf -- plan
```

Expect **2 added** followed by **No changes**. If you restored your original Windows n8n data instead of starting fresh, follow the [existing-instance adoption instructions](specs/002-approval-workflows/quickstart.md#terraform-workflow-management).

### 4. Check Ollama

Run `ollama list`. Pull any models missing from the list:

```sh
ollama pull qwen3:4b
ollama pull qwen2.5:3b
ollama pull llama3.2:3b
ollama pull granite4:3b
```

## Start the whole project

With n8n, PostgreSQL and Ollama running, start all six labs:

```sh
npm start
```

Leave Terminal open. In the [Inventory Portal](http://127.0.0.1:5173/), select **SALES_REP** and enter **Order GTA6**. Look for the order number and `PENDING_MANAGER`, then switch to **MANAGER** to approve it.

For the 101-copy video, use `npm start -- --approval-demo` in place of `npm start`. It runs the same project with 150 GTA6 copies available from Vanguard for that run.
