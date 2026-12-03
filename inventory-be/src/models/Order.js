import { DataTypes } from 'sequelize';

export function defineOrder(db) {
  return db.define('Order', {
    idempotencyKey: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'idempotency_key' },
    requester: { type: DataTypes.INTEGER },
    sku: { type: DataTypes.STRING, allowNull: false },
    product: { type: DataTypes.STRING, allowNull: false },
    supplier: { type: DataTypes.STRING, allowNull: false },
    quantity: { type: DataTypes.INTEGER, allowNull: false },
    status: { type: DataTypes.STRING, allowNull: false, defaultValue: 'PENDING' }
  }, { tableName: 'orders' });
}

export async function saveOrder(Order, key, body, context = {}) {
  const invalid = message => Object.assign(new Error(message), { status: 400 });
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key || '')) throw invalid('A UUID v4 Idempotency-Key is required.');
  const fields = ['sku', 'product', 'supplier'];
  if (!fields.every(field => typeof body?.[field] === 'string' && body[field].trim() && body[field].length <= 255)
    || !Number.isSafeInteger(body.quantity) || body.quantity < 1 || body.quantity > 2147483647) throw invalid('Invalid purchase order details.');
  const defaults = Object.fromEntries(fields.map(field => [field, body[field].trim()]));
  defaults.quantity = body.quantity;
  const [order, created] = await Order.findOrCreate({ where: { idempotencyKey: key.toLowerCase() }, defaults: context.requester ? { ...defaults, requester: context.requester, status: 'PENDING_MANAGER' } : defaults, ...(context.transaction && {transaction:context.transaction}) });
  if (context.requester && order.requester !== context.requester) throw Object.assign(new Error('This order belongs to another requester.'), {status:409});
  if (Object.entries(defaults).some(([field, value]) => order[field] !== value)) throw Object.assign(new Error('This key belongs to a different purchase order.'), { status: 409 });
  return { order, created };
}
