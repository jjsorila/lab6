import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const envFile = fileURLToPath(new URL('.env.terraform', root));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const args = process.argv.slice(2);
if (['adopt', 'plan', 'apply', 'import', 'refresh'].includes(args[0]) && !process.env.N8N_API_KEY?.trim()) {
  console.error('Set N8N_API_KEY in the project-local .env.terraform file.');
  process.exit(1);
}
const run = (command) => spawnSync(process.env.TERRAFORM_BIN || 'terraform', command, {
  cwd: fileURLToPath(new URL('terraform/', root)), stdio: 'inherit', windowsHide: true
});
if (args[0] === 'adopt') {
  for (const name of ['order-created', 'user-onboard']) {
    const address = `n8n_workflow.approval["${name}"]`;
    const { id } = JSON.parse(readFileSync(new URL(`workflows/${name}.json`, root), 'utf8'));
    const lookup = spawnSync(process.env.TERRAFORM_BIN || 'terraform', ['state', 'show', address], {
      cwd: fileURLToPath(new URL('terraform/', root)), stdio: 'ignore', windowsHide: true
    });
    if (lookup.status === 0) continue;
    const imported = run(['import', '-input=false', address, id]);
    if (imported.status !== 0) process.exit(imported.status ?? 1);
  }
  process.exit(0);
}
const result = run(args);
if (result.error) console.error('Could not launch Terraform:', result.error.message);
process.exitCode = result.status ?? 1;
