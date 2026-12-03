import { selectTool } from './selectTool.js';

export function createOrderAgent({ ollamaService, env = process.env, fetchImpl = fetch }) {
  return {
    id: 'order_agent', name: 'Order Agent', model: env.ORDER_MODEL || 'llama3.2:3b',
    async submit(request, winner, { key, cookie, record, signal }) {
      if (!await selectTool(ollamaService, this.model, 'create_purchase_order', 'Create the verified internal purchase order for ' + request.quantity + ' x ' + winner.name + ' from ' + winner.supplier, signal)) return 'The Order Agent did not submit the order.';
      await record('create_purchase_order');
      const response = await fetchImpl(new URL('/orders', env.INVENTORY_BE_URL), { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key, ...(cookie && {cookie}) },
        body: JSON.stringify({ sku: winner.sku, product: winner.name, supplier: winner.supplier, quantity: request.quantity }),
        signal: AbortSignal.any([AbortSignal.timeout(15000), ...(signal ? [signal] : [])]) });
      if (response.status === 401 || response.status === 403) throw new Error('Select an active Sales Rep in the portal to order.');
      if (!response.ok) throw new Error(response.status === 409 ? 'This request key already belongs to another order.' : 'Could not verify the order. Retry the same request.');
      const order = await response.json();
      if (response.status === 200) return 'Order #' + order.id + ' already exists for ' + order.quantity + ' \u00d7 ' + order.product + (cookie ? ' (' + order.status + ')' : '') + '. No duplicate was created.';
      return 'Order #' + order.id + ' is ' + order.status + ': ' + order.quantity + ' × ' + order.product + ' from ' + order.supplier + '.';
    }
  };
}
