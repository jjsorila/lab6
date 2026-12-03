import {useEffect, useRef, useState} from 'react';

async function api(path, body) {
  const response = await fetch('/api/portal/'+path, body === undefined ? {} : {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Portal request failed.');
  return data;
}
export default function ApprovalPortal({busy,onActor}) {
  const [actors,setActors] = useState([]);
  const [actor,setActor] = useState(null);
  const [snapshot,setSnapshot] = useState(null);
  const [message,setMessage] = useState('');
  const [saving,setSaving] = useState(false);
  const [revision,refresh] = useState(0);
  const changed = useRef(onActor);
  changed.current = onActor;
  useEffect(()=>{
    let live = true;
    api('session').then(value=>{if(live){setActor(value);changed.current(value);}}).catch(()=>{});
    return ()=>{live=false;};
  },[]);
  useEffect(()=>{
    let live = true;
    async function load(){
      try {
        const list = await api('actors');
        if(live)setActors(list);
        if(!actor)return;
        const [orders,inbox] = await Promise.all([api('orders'),api('inbox')]);
        if(live)setSnapshot({orders,...inbox});
      } catch(error){if(live)setMessage(error.message);}
    }
    load();
    const timer=setInterval(load,2500);
    return ()=>{live=false;clearInterval(timer);};
  },[actor,revision]);
  async function act(fn){
    setSaving(true);setMessage('');
    try { await fn(); refresh(n=>n+1); }
    catch(error){setMessage(error.message);}
    finally{setSaving(false);}
  }
  return <section className="approval-panel" aria-label="Approval workspace">
    <label>Demo identity <select aria-label="Demo identity" value={actor?.id || ''} disabled={busy || saving}
      onChange={e=>{const id=Number(e.target.value);act(async()=>{const a=await api('session',{actor:id});setSnapshot(null);setActor(a);changed.current(a);});}}>
      <option value="" disabled>Select an identity</option>{actors.map(a=><option key={a.id} value={a.id}>{a.name} · {a.role}</option>)}
    </select></label>
    {actor && <details key={actor.id} open={actor.role!=='SALES_REP'}><summary>Orders and approvals</summary>
      {actor.role==='MANAGER' && <form onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const body=Object.fromEntries(new FormData(form));act(async()=>{await api('users',body);form.reset();setMessage('Submitted for Admin approval.');});}}>
        <label>Sales Rep name <input required name="name" maxLength={160}/></label>
        <label>Email <input required type="email" name="email"/></label><button disabled={saving}>Submit for onboarding</button>
      </form>}
      {snapshot && <>
        {actor.role==='SALES_REP' && <><h3>My orders</h3>{snapshot.orders.length===0 && <p>No orders yet.</p>}{snapshot.orders.map(o=><p key={o.id}>#{o.id} · {o.quantity} × {o.product} · {o.supplier} · {o.status}</p>)}</>}
        {actor.role!=='SALES_REP' && <><h3>Awaiting review</h3>{!snapshot.requests.length && <p>No pending reviews.</p>}{snapshot.requests.map(r=><div key={r.id}><strong>{r.label}</strong> {r.decision?'Decision submitted':<>
          {['approve','reject'].map(decision=><button key={decision} disabled={saving} onClick={()=>act(()=>api('decisions',{id:r.id,stage:r.stage,decision}))}>{decision==='approve'?'Approve':'Reject'}</button>)}</>}</div>)}</>}
        <h3>Notifications</h3>{snapshot.notifications.length===0 && <p>No notifications yet.</p>}{snapshot.notifications.map(n=><p key={n.id}>{n.message}</p>)}
      </>}
    </details>}
    {message && <p role="status">{message}</p>}
  </section>;
}
