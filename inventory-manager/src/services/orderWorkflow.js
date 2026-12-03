import { selectTool } from './selectTool.js';
import { createOrderAgent } from './orderAgentService.js';

import { parseOrder } from '../../../shared/parseOrder.js';
export { parseOrder };

export function createOrderWorkflow({ ollamaService, supplierAgent, env = process.env, fetchImpl = fetch }) {
  const orderAgent = createOrderAgent({ ollamaService, env, fetchImpl });
  return { orderAgent, async run(input, request, { key, cookie, onStatus, onTool, signal }) {
    const toolsUsed = [], routesUsed = [];
    const result = reply => ({ reply, toolsUsed, routesUsed });
    const record = async name => { toolsUsed.push(name); await onTool?.({ name }); };
    const status = async (agent, model) => onStatus({ state: 'active', agent, model, label: agent + ' - ' + model });
    if (!key || !Number.isSafeInteger(request.quantity) || request.quantity < 1) return result('A request key and a positive whole quantity are required.');
    if (!await selectTool(ollamaService, env.ROUTER_MODEL, 'delegate_to_supplier_agent', 'Find the highest-stock supplier before placing this requested order: ' + input, signal, true)) return result('I could not route the order to a supplier lookup.');
    routesUsed.push('delegate_to_supplier_agent');
    await status(supplierAgent.name, supplierAgent.model);
    const { winner, reason } = await supplierAgent.findOrderSupplier(request, { record, signal });
    if (!winner) return result(reason);
    routesUsed.push('delegate_to_order_agent');
    await status(orderAgent.name, orderAgent.model);
    return result(await orderAgent.submit(request, winner, { key, cookie, record, signal }));
  } };
}
