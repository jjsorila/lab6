import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { parseOrder } from '../../shared/parseOrder.js';

import ApprovalPortal from './ApprovalPortal.jsx';

function submissionKey(query, actor) {
  const order = parseOrder(query.trim());
  if (!order) return crypto.randomUUID();
  const title = order.title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const storageKey = 'lab5.order.' + JSON.stringify([actor, title, order.quantity]);
  let key = sessionStorage.getItem(storageKey);
  if (!key) {
    key = crypto.randomUUID();
    sessionStorage.setItem(storageKey, key);
  }
  return key;
}

const prompts = [
  { label: 'Show all stock', query: 'Show all games with stock levels, prices, and status.' },
  { label: 'Out of stock items', query: 'Which games are out of stock?' },
  { label: 'Compare GTA 6 & Elden Ring', query: 'Compare GTA 6 and Elden Ring stock and prices.' },
  { label: 'Summary', query: 'Give me the inventory summary.' }
];
function Mark({ small = false }) {
  return <span className={small ? 'mark small' : 'mark'} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m4 7 8-4 8 4v10l-8 4-8-4V7Zm0 0 8 4 8-4M12 11v10M8 5l8 4" /></svg></span>;
}
export default function App() {
  const [actor, setActor] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({ state: 'ready', label: 'Ready' });
  const [agents, setAgents] = useState([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);
  const requestRef = useRef(null);
  const inputRef = useRef(null);

  const busyRef = useRef(false);
  useEffect(() => {
    let alive = true;
    async function health() {
      try {
        const response = await fetch('/api/health');
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (alive) { setAgents(data.agents || []); setConnected(true); }
      } catch { if (alive) setConnected(false); }
    }
    health(); window.addEventListener('focus', health);
    const interval = setInterval(health, 15000);
    return () => { alive = false; clearInterval(interval); window.removeEventListener('focus', health); requestRef.current?.abort(); };
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); }, [messages]);
  async function send(query) {
    if (busyRef.current || !query.trim()) return;
    busyRef.current = true;
    setError(''); setBusy(true); setInput('');
    const id = crypto.randomUUID();
    const history = messages.filter((message) => message.content && !message.failed).map(({ role, content }) => ({ role, content })).slice(-8);
    setMessages((current) => [...current, { role: 'user', content: query }, { id, role: 'assistant', content: '', tools: [] }]);
    const controller = new AbortController(); requestRef.current = controller;
    const update = (patch) => setMessages((current) => current.map((message) => message.id === id ? patch(message) : message));
    let completed = false;
    try {
      const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, history, idempotency_key: submissionKey(query, actor?.id) }), signal: controller.signal });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || 'Request failed.'); }
      if (!response.body) throw new Error('Streaming is unavailable in this browser.');
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
      function consume(frame) {
        const lines = frame.split('\n'); const event = lines.find((line) => line.startsWith('event:'))?.slice(6).trim();
        const payload = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
        if (!payload) return;
        const data = JSON.parse(payload);
        if (event === 'status') setStatus(data);
        if (event === 'token') update((message) => ({ ...message, content: message.content + data.text }));
        if (event === 'tool') update((message) => ({ ...message, tools: [...new Set([...message.tools, data.name])] }));
        if (event === 'done') { completed = true; update((message) => ({ ...message, content: data.reply, tools: [...new Set(data.toolsUsed)] })); }
        if (event === 'error') throw new Error(data.message);
      }
      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, '\n');
        let index;
        while ((index = buffer.indexOf('\n\n')) !== -1) { consume(buffer.slice(0, index)); buffer = buffer.slice(index + 2); }
        if (done) break;
      }
      if (!completed) throw new Error('The connection ended before a reply arrived. Please try again.');
    } catch (failure) {
      controller.abort();
      const message = failure.name === 'AbortError' ? 'Response stopped. Send another message when ready.' : failure.message;
      setError(message); update((item) => ({ ...item, failed: true, content: item.content || message }));
    } finally { setBusy(false); busyRef.current = false; setStatus({ state: 'ready', label: 'Ready' }); requestRef.current = null; inputRef.current?.focus(); }
  }
  const configLabel = agents.map((agent) => `${agent.name} - ${agent.model}`).join(' · ');
  return <><a className="skip-link" href="#composer">Skip to message input</a><main className="app-shell wrap">
    <header className="header">
      <div className="brand"><Mark /><div><h1>Inventory Portal</h1><p>Game Store Stock Assistant</p></div></div>
      <div className="connection" title={connected ? configLabel : 'Start the local services to connect'}>
        <span aria-live="polite" className={`status ${busy ? 'active' : ''} ${!connected ? 'offline' : ''}`}><span className="status-dot" />{busy ? status.label : connected ? 'Ready' : 'Offline'}</span>
      </div>
    </header>
    <ApprovalPortal busy={busy} onActor={a => { setActor(a); setMessages([]); }} />
    <section className={`feed ${messages.length ? '' : 'empty-feed'}`} aria-label="Conversation" aria-busy={busy}>
      {!messages.length && <div className="welcome" data-enter><span className="eyebrow"><span /> YOUR STORE, AT A GLANCE</span><h2>What’s on<br />the shelf?</h2><p>Check game stock, compare prices, and get<br className="desktop-break" /> a clear picture of your inventory.</p><div className="capabilities"><span>Live stock</span><span>Price comparisons</span><span>Inventory summaries</span></div></div>}
      {messages.map((message, index) => <article key={message.id || index} className={`message ${message.role} ${message.failed ? 'failed' : ''}`}>
        {message.role === 'assistant' && <Mark small />}
        <div className="message-body"><span className="sender">{message.role === 'user' ? 'You' : 'Stock assistant'}</span><div className="bubble">
          {message.content ? <Markdown remarkPlugins={[remarkGfm]}>{message.content}</Markdown> : <span className="thinking">Checking inventory<span className="thinking-dots">…</span></span>}
        </div>{message.tools?.length > 0 && <div className="tools">{message.tools.map((tool) => <span key={tool}>↳ {tool}</span>)}</div>}</div>
      </article>)}<div ref={endRef} />
    </section>
    <div className="bottom-panel"><div className="prompt-heading"><span>QUICK QUERIES</span><span>Inventory and purchase orders</span></div>
      <div className="prompts" aria-label="Quick prompts">{prompts.map((prompt) => <button key={prompt.label} disabled={busy} onClick={() => send(prompt.query)}>{prompt.label}<span aria-hidden="true">↗</span></button>)}</div>
      {error && <p className="error" role="alert">{error}</p>}
      <label htmlFor="query" className="composer-label">Ask about game inventory</label>
      <form id="composer" className="composer" onSubmit={(event) => { event.preventDefault(); send(input); }}>
        <div className="input-wrap"><input id="query" ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} maxLength={1000} placeholder="Ask about game stock, prices, or comparisons…" autoComplete="off" disabled={busy} /></div>
        {busy ? <button type="button" className="send stop" onClick={() => requestRef.current?.abort()}>Stop <span aria-hidden="true">■</span></button> : <button className="send" disabled={!input.trim()}>Send <span aria-hidden="true">↑</span></button>}
      </form><p className="composer-note">Purchases need Manager approval. Orders over 100 units also need CFO approval.</p>
    </div>
  </main></>;
}
