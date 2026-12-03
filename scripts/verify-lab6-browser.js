import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import express from 'express';
import {createServer as createVite} from 'vite';
import {createDatabase} from '../inventory-be/src/config/database.js';
import {defineOrder} from '../inventory-be/src/models/Order.js';
import {createApp} from '../inventory-be/src/app.js';
import {createApprovals} from '../inventory-be/src/approvals.js';

const db=createDatabase(),schema='lab6_browser_'+crypto.randomUUID().replaceAll('-','');
db.options.define={...db.options.define,schema};
const profile=await mkdtemp(path.join(tmpdir(),'lab6-browser-'));
const servers=[],children=[];
const env={...process.env};
let timer,vite,socket,created=false,delivery=Promise.resolve();
async function until(fn,timeout=60000){
  const end=Date.now()+timeout;
  while(Date.now()<end){const value=await fn();if(value)return value;await delay(250);}
  throw Error('Timed out: '+fn.toString());
}
async function serve(app,port=0){
  const s=app.listen(port,'127.0.0.1');servers.push(s);await once(s,'listening');
  return 'http://127.0.0.1:'+s.address().port;
}
function launch(exe,args){
  const child=spawn(exe,args,{env,stdio:'ignore',windowsHide:true});
  children.push(child);
  return child;
}
try{
  await db.createSchema(schema);created=true;
  const Order=defineOrder(db);
  env.LAB6_WORKFLOW_KEY ||= (await readFile(new URL('../.lab6-workflow-key',import.meta.url),'utf8')).trim();
  const approvals=await createApprovals(db,Order,env);
  const backend=await serve(createApp({Order,approvals}),Number(env.INVENTORY_BE_PORT || 4001));
  env.INVENTORY_BE_URL=backend;
  timer=setInterval(()=>{delivery=delivery.then(()=>approvals.deliver()).catch(e=>console.warn(e.message));},500);
  for(const [id,file] of [['APEX','apex-supply'],['VANGUARD','vanguard-wholesale'],['NEXUS','nexus-distribution']]){
    const catalog=JSON.parse(await readFile(new URL('../suppliers/'+file+'.json',import.meta.url)));
    if(id==='VANGUARD')catalog.products.find(p=>p.sku==='GAME-GTA6').stock=150;
    env['SUPPLIER_'+id+'_URL']=await serve(express().get('/products',(_,res)=>res.json(catalog.products)));
  }
  const probe=express().listen(0,'127.0.0.1');
  await once(probe,'listening');env.INVENTORY_MANAGER_PORT=String(probe.address().port);
  await new Promise(resolve=>probe.close(resolve));
  const manager='http://127.0.0.1:'+env.INVENTORY_MANAGER_PORT;
  launch(process.execPath,['inventory-manager/src/server.js']);
  await until(()=>fetch(manager+'/api/health').then(r=>r.ok,()=>false));
  vite=await createVite({root:'inventory-fe',server:{port:0,host:'127.0.0.1',proxy:{'/api/portal':backend,'/api':manager}}});
  await vite.listen();
  const browser=launch(env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank']);
  const port=await until(()=>{if(browser.exitCode!==null)throw Error('Chrome exited');return readFile(path.join(profile,'DevToolsActivePort'),'utf8').then(s=>s.trim().split(/\r?\n/)[0],()=>false);});
  const [page]=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  socket=new WebSocket(page.webSocketDebuggerUrl);await once(socket,'open');
  let index=0;const pending=new Map();
  socket.onmessage=({data})=>{const m=JSON.parse(data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}};
  async function call(method,params){
    const id=++index;const reply=new Promise(resolve=>pending.set(id,resolve));socket.send(JSON.stringify({id,method,params}));const m=await reply;if(m.error)throw Error(m.error.message);return m.result;
  }
  async function evaluate(expression){
    const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  await call('Page.navigate',{url:'http://127.0.0.1:'+vite.httpServer.address().port});
  const text=()=>evaluate('document.body.innerText');
  async function identity(role){
    await until(()=>evaluate("!!Array.from(document.querySelectorAll('select option')).find(o=>o.textContent.endsWith("+JSON.stringify('· '+role)+"))"));
    await evaluate("(()=>{const s=document.querySelector('select');s.value=Array.from(s.options).find(o=>o.textContent.endsWith("+JSON.stringify('· '+role)+")).value;s.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await until(()=>evaluate("!document.querySelector('select').disabled && document.querySelector('details') !== null"));
    await evaluate("document.querySelector('details').open=true");
  }
  async function purchase(quantity){
    await identity('SALES_REP');
    const query='Order '+quantity+' copies of GTA6';
    await evaluate("(()=>{const el=document.querySelector('#query');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"+JSON.stringify(query)+");el.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await evaluate("document.querySelector('#composer').requestSubmit()");
    await until(async()=>{const t=await text();if(t.includes('No duplicate') || t.includes('did not submit'))throw Error(t.slice(-700));return t.includes(' × GTA 6') && t.includes('PENDING_MANAGER') && !await evaluate("document.querySelector('select').disabled");},240000);
    console.log('Browser submitted',quantity,'through Ollama.');
  }
  async function clickDecision(role,action){
    await identity(role);
    const selector="Array.from(document.querySelectorAll('.approval-panel button')).find(b=>b.textContent==="+JSON.stringify(action)+")";
    await until(()=>evaluate('!!('+selector+')'));
    await evaluate(selector+'.click()');
    await until(async()=>!(await text()).includes('Decision submitted') && (await text()).includes('No pending reviews.'));
  }
  for(const [quantity,managerDecision,cfoDecision] of [[100,'Approve'],[101,'Approve','Approve'],[99,'Reject'],[102,'Approve','Reject']]){
    const expected=managerDecision==='Reject'||cfoDecision==='Reject'?'REJECTED':'APPROVED';
    await purchase(quantity);await clickDecision('MANAGER',managerDecision);
    if(cfoDecision)await clickDecision('CFO',cfoDecision);
    await identity('SALES_REP');
    await until(async()=> (await text()).includes(quantity+' × GTA 6 · Vanguard Wholesale · '+expected));
    console.log('Browser verified',quantity,expected);
  }
  for(const action of ['Approve','Reject']){
    await identity('MANAGER');
    await evaluate("(()=>{const f=document.querySelector('.approval-panel form');f.elements.name.value='Browser applicant';f.elements.email.value="+JSON.stringify(action+'@lab.test')+";f.requestSubmit();})()");
    await until(async()=>(await text()).includes('Submitted for Admin approval.'));
    await clickDecision('ADMIN',action);
    await identity('MANAGER');
    await until(async()=>(await text()).includes(action.toLowerCase()+'@lab.test · '+(action==='Approve'?'ACTIVE':'REJECTED')));
    console.log('Browser verified onboarding',action);
  }
  assert.equal(await Order.count(),4);
}finally{
  clearInterval(timer);await delivery;socket?.close();
  for(const c of children)c.kill();
  await vite?.close();
  for(const s of servers)await new Promise(resolve=>s.close(resolve));
  if(created)await db.dropSchema(schema);await db.close();
  if(path.dirname(profile)===tmpdir() && path.basename(profile).startsWith('lab6-browser-'))await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:250});
}
