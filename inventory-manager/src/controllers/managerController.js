import { createGuardrailsService } from '../services/guardrails.js';
export function createManagerController({ agent }) {
  const guardrails = createGuardrailsService();
  return {
    async chat(req, res) {
      const query = guardrails.validateInput(req.body?.query);
      const abort = new AbortController();
      res.on('close', () => abort.abort());
      res.status(200).set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.flushHeaders();
      const emit = (event, data) => { if (!res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
      const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': heartbeat\n\n'); }, 15000);
      try {
        const result = await agent.handleQuery(query, req.body.history, { cookie: req.headers.cookie?.split(';').map(value => value.trim()).find(value => /^lab6=[a-f0-9-]{36}$/.test(value)), key: req.body.idempotency_key, signal: abort.signal, onStatus: (status) => emit('status', status), onTool: ({ name }) => emit('tool', { name }) });
        // SSE chunks preserve whitespace and let the UI render long replies incrementally.
        for (const text of result.reply.match(/.{1,100}(?:\s|$)|.{1,100}/gs) || []) emit('token', { text });
        emit('done', result);
      } catch (error) {
        if (!abort.signal.aborted) emit('error', { message: error.message.includes('fetch') ? 'Cannot reach a local service. Check PostgreSQL, the inventory backend, and Ollama.' : error.message });
      } finally {
        clearInterval(heartbeat);
        emit('status', { state: 'ready', agent: null, model: null, label: 'Ready' });
        res.end();
      }
    }
  };
}
