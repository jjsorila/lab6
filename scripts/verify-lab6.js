// Run against the published n8n workflows using an isolated PostgreSQL schema.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createDatabase} from '../inventory-be/src/config/database.js';
import {createApprovals} from '../inventory-be/src/approvals.js';
import {createApp} from '../inventory-be/src/app.js';
import {defineOrder} from '../inventory-be/src/models/Order.js';
import {defineProduct} from '../inventory-be/src/models/Product.js';
const db=createDatabase();
const schema='lab6_verify_'+crypto.randomUUID().replaceAll('-','');
db.options.define={...db.options.define,schema};
const port=Number(process.env.INVENTORY_BE_PORT || 4001);
const base='http://127.0.0.1:'+port;
let server, approvals;
const env={...process.env,LAB6_WORKFLOW_KEY:process.env.LAB6_WORKFLOW_KEY || (await readFile(new URL('../.lab6-workflow-key',import.meta.url),'utf8')).trim()};
async function api(path,cookie,body,key){
  const res=await fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(cookie && {Cookie:cookie}),...(key && {'Idempotency-Key':key})},body:body && JSON.stringify(body)});
  const data=await res.json();
  if(!res.ok) throw Object.assign(Error(path+': '+JSON.stringify(data)),{status:res.status});
  return {data,cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
async function until(read){
  for(let i=0;i<90;i++){
    try{await approvals.deliver();}catch(e){if(i%10===0)console.warn(e.message);}
    const value=await read();
    if(value)return value;
    await delay(500);
  }
  throw Error('Workflow timed out waiting for '+read.toString());
}
try {
  await db.createSchema(schema);
  const Product=defineProduct(db);
  const Order=defineOrder(db);
  // Seed a historical row in the pre-Lab-6 schema, then apply the additive migration.
  await Order.sync();
  await Order.create({idempotencyKey:crypto.randomUUID(),sku:'OLD',product:'Historical',supplier:'Old supplier',quantity:1});
  await db.getQueryInterface().removeColumn(Order.getTableName(),'requester');
  let interruptStart=true, dropResumeReply=true;
  approvals=await createApprovals(db,Order,env,async(url,options)=>{
    if(interruptStart){interruptStart=false;throw Error('Simulated interrupted start delivery');}
    const reply=await fetch(url,options);
    if(dropResumeReply && String(url).includes('/webhook-waiting/') && reply.ok){
      dropResumeReply=false;
      throw Error('Simulated lost acknowledgement after successful resume');
    }
    return reply;
  });
  assert.equal((await Order.findOne({where:{sku:'OLD'}})).status,'PENDING');
  assert.equal(await db.models.LabReview.count(),0);
  const product=await Product.create({sku:'LAB6',name:'Test game',category:'Games',price:10,stock:8});
  server=createApp({Order,approvals}).listen(port,'127.0.0.1');
  await once(server,'listening');
  const actors=(await api('/api/portal/actors')).data;
  const sessions={};
  for(const a of actors)sessions[a.role]=(await api('/api/portal/session',null,{actor:a.id})).cookie;
  const inbox=async role=>(await api('/api/portal/inbox',sessions[role])).data;
  async function decide(role,label,decision){
    const row=await until(async()=>(await inbox(role)).requests.find(r=>r.label===label));
    await api('/api/portal/decisions',sessions[role],{id:row.id,stage:row.stage,decision});
    return row;
  }
  for(const [quantity,manager,cfo,expected] of [[100,'approve',null,'APPROVED'],[101,'reject',null,'REJECTED'],[101,'approve','approve','APPROVED'],[101,'approve','reject','REJECTED']]){
    const key=crypto.randomUUID(), body={sku:'LAB6',product:'Test game',supplier:'Fixture supplier',quantity};
    const rep=sessions.SALES_REP;
    const {data:order}=await api('/orders',rep,body,key);
    assert.equal(order.status,'PENDING_MANAGER');
    assert.equal((await api('/orders',rep,body,key)).data.id,order.id);
    const label='Order #'+order.id+' · '+quantity+' × Test game · Fixture supplier';
    const row=await decide('MANAGER',label,manager);
    await assert.rejects(api('/api/portal/decisions',sessions.CFO,{id:row.id,stage:row.stage,decision:'approve'}),{status:403});
    if(cfo) await decide('CFO',label,cfo);
    await until(async()=>(await Order.findByPk(order.id)).status===expected);
    assert.equal((await api('/orders',rep,body,key)).data.status,expected);
    assert.equal((await inbox('SALES_REP')).notifications.filter(n=>n.message===label+' · '+expected).length,1);
    assert.equal((await inbox('MANAGER')).notifications.filter(n=>n.message===label+' · '+expected).length,cfo?1:0);
    console.log('Verified',quantity,manager,cfo || '',expected);
  }
  for(const decision of ['approve','reject']){
    const email=decision+'@example.test',name='Test '+decision;
    const {data:user}=await api('/api/portal/users',sessions.MANAGER,{name,email});
    assert.equal(user.status,'PENDING_APPROVAL');
    await decide('ADMIN',name+' · '+email,decision);
    const status=decision==='approve'?'ACTIVE':'REJECTED';
    await until(async()=>(await inbox('MANAGER')).notifications.some(n=>n.message===name+' · '+email+' · '+status));
    assert.equal((await api('/api/portal/actors')).data.some(a=>a.id===user.id),decision==='approve');
    console.log('Verified onboarding',status);
  }
  assert.equal((await product.reload()).stock,8);
  assert.equal(interruptStart,false);
  assert.equal(dropResumeReply,false);
  console.log('Verified interrupted delivery recovery, unchanged stock and historical PENDING order.');
}finally{
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  await db.dropSchema(schema);
  await db.close();
}
