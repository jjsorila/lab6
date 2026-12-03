import { createDatabase } from './config/database.js';
import { defineProduct } from './models/Product.js';
import { seedProducts } from './seeders/seedProducts.js';
import { createProductRepository } from './repositories/productRepository.js';
import { createProductService } from './services/productService.js';
import { createApp } from './app.js';
import { defineOrder } from './models/Order.js';
import { createApprovals } from './approvals.js';
import { readFileSync, existsSync } from 'node:fs';
const keyFile = new URL('../../.lab6-workflow-key',import.meta.url);
if (!process.env.LAB6_WORKFLOW_KEY && existsSync(keyFile)) process.env.LAB6_WORKFLOW_KEY = readFileSync(keyFile,'utf8').trim();
const sequelize = createDatabase();
try {
  const Order = defineOrder(sequelize);
  const Product = defineProduct(sequelize);
  await sequelize.authenticate();
  const approvals = await createApprovals(sequelize, Order);
  if (process.env.SEED_ON_START !== 'false') await seedProducts(Product);
  const productService = createProductService({ productRepository: createProductRepository({ Product }) });
  if (!process.env.LAB6_WORKFLOW_KEY) console.warn('Approval delivery is waiting for the Lab 6 workflow credential. See the Lab 6 quickstart.');
  let running = false;
  const timer = setInterval(async () => {
    if (running || !process.env.LAB6_WORKFLOW_KEY) return;
    running = true;
    try { await approvals.deliver(); } catch (error) { console.warn('Approval delivery pending:', error.message); }
    finally { running = false; }
  }, 500);
  const server = createApp({ productService, Order, approvals }).listen(Number(process.env.INVENTORY_BE_PORT || 4001), '127.0.0.1', () => console.log('Inventory backend ready.'));
  const close = () => { clearInterval(timer); server.close(async () => { await sequelize.close(); process.exit(); }); };
  process.on('SIGINT', close); process.on('SIGTERM', close);
} catch (error) { console.error(`Database startup failed: ${error.name}. Check root .env and run npm run setup:db for a fresh database.`); await sequelize.close(); process.exitCode = 1; }
