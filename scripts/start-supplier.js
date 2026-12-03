import { readFileSync } from 'node:fs';
import jsonServer from 'json-server';
import { fileURLToPath } from 'node:url';
const catalogs = {
  apex: { file: '../suppliers/apex-supply.json', port: 'SUPPLIER_APEX_PORT', name: 'SUPPLIER_APEX_NAME' },
  vanguard: { file: '../suppliers/vanguard-wholesale.json', port: 'SUPPLIER_VANGUARD_PORT', name: 'SUPPLIER_VANGUARD_NAME' },
  nexus: { file: '../suppliers/nexus-distribution.json', port: 'SUPPLIER_NEXUS_PORT', name: 'SUPPLIER_NEXUS_NAME' }
};
const key = process.argv[2];
if (!Object.hasOwn(catalogs, key)) throw new Error('Choose apex, vanguard, or nexus.');
const config = catalogs[key];
const app = jsonServer.create();
app.use(jsonServer.defaults({ logger: false }));
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  res.status(405).json({ error: 'Supplier catalogs are read-only.' });
});
const catalogPath = fileURLToPath(new URL(config.file, import.meta.url));
if (key === 'vanguard' && process.argv.includes('--approval-demo')) {
  const fixture = JSON.parse(readFileSync(catalogPath, 'utf8'));
  fixture.products.find(product => product.sku === 'GAME-GTA6').stock = 150;
  app.use(jsonServer.router(fixture));
  console.log('Lab 6 demo fixture: Vanguard offers 150 GTA 6 units.');
} else {
  app.use(jsonServer.router(catalogPath));
}
const port = Number(process.env[config.port] || ({ apex: 4003, vanguard: 4004, nexus: 4005 }[key]));
const server = app.listen(port, '127.0.0.1', () => console.log(`${process.env[config.name] || key} supplier ready on ${port}.`));
process.on('SIGINT', () => server.close());
process.on('SIGTERM', () => server.close());
