import {afterAll,beforeAll,expect,it} from 'vitest';
import {once} from 'node:events';
import {createDatabase} from '../../src/config/database.js';
import {defineOrder} from '../../src/models/Order.js';
import {createApprovals,nextStatus} from '../../src/approvals.js';
import {createApp} from '../../src/app.js';

it('enforces valid decision names and stage boundaries',()=>{
  expect(()=>nextStatus('PENDING','approve',1)).toThrow();
  expect(()=>nextStatus('PENDING_MANAGER','later',1)).toThrow();
  expect(nextStatus('PENDING_MANAGER','approve',100)).toBe('APPROVED');
  expect(nextStatus('PENDING_MANAGER','approve',101)).toBe('PENDING_CFO');
  expect(nextStatus('PENDING_CFO','approve',101)).toBe('APPROVED');
  expect(nextStatus('PENDING_APPROVAL','approve')).toBe('ACTIVE');
  expect(nextStatus('PENDING_APPROVAL','reject')).toBe('REJECTED');
});

let db, schema, server, base, flows, Order;
beforeAll(async()=>{
  process.loadEnvFile('.env');
  db=createDatabase();
  schema='lab6_test_'+crypto.randomUUID().replaceAll('-','');
  await db.createSchema(schema);
  db.options.define={...db.options.define,schema};
  Order=defineOrder(db);
  await Order.sync();
  await db.getQueryInterface().removeColumn(Order.getTableName(),'requester');
  flows=await createApprovals(db,Order,{N8N_URL:'http://127.0.0.1:1',LAB6_WORKFLOW_KEY:'test'});
  server=createApp({Order,approvals:flows}).listen(0,'127.0.0.1');
  await once(server,'listening');
  base='http://127.0.0.1:'+server.address().port;
});
afterAll(async()=>{
  if(server) await new Promise(resolve=>server.close(resolve));
  if(schema)await db.dropSchema(schema);
  await db?.close();
});
async function request(path,body,headers={},method=body?'POST':'GET'){
  return fetch(base+path,{method,headers:{'Content-Type':'application/json',...headers},body:body && JSON.stringify(body)});
}
it('isolates actors, preserves queued work through failed delivery and deduplicates concurrent decisions',async()=>{
  const sessions={};
  for(const a of await (await request('/api/portal/actors')).json()){
    const r=await request('/api/portal/session',{actor:a.id});
    sessions[a.role]={Cookie:r.headers.get('set-cookie').split(';')[0]};
  }
  const manager=sessions.MANAGER, rep=sessions.SALES_REP;
  expect((await request('/api/portal/session')).status).toBe(401);
  expect((await request('/api/portal/session',null,rep)).status).toBe(200);
  expect((await request('/api/portal/session',{actor:999999})).status).toBe(403);
  const body={sku:'GAME',product:'Fixture',supplier:'Top',quantity:101};
  const key={'Idempotency-Key':crypto.randomUUID()};
  expect((await request('/orders',body,manager)).status).toBe(403);
  const {id}=await (await request('/orders',body,{...key,...rep})).json();
  expect((await request('/orders',body,{...key,...rep})).status).toBe(200);
  expect(await (await request('/api/portal/orders',null,rep)).json()).toHaveLength(1);
  await expect(flows.deliver()).rejects.toThrow();
  const row=await db.models.LabReview.findOne({where:{kind:'order',record:id}});
  expect(row.attempts).toBe(1);
  async function register(row,owner='execution'){
    return request('/internal/reviews/register',{owner,resume:'http://127.0.0.1:1/webhook-waiting/test'},{'X-Review-Token':row.token});
  }
  async function finish(row,status){
    return request('/'+row.kind+'s/'+row.record+'/status',{owner:'execution',status},{'X-Review-Token':row.token},'PATCH');
  }
  expect((await request('/internal/reviews/register',{})).status).toBe(403);
  expect((await register(row)).status).toBe(200);
  expect(await (await register(row,'duplicate')).json()).toEqual({accepted:false});
  const decision={id:row.id,stage:row.stage,decision:'approve'};
  expect((await request('/api/portal/decisions',decision,sessions.CFO)).status).toBe(403);
  const results=await Promise.all(['approve','reject'].map(d=>request('/api/portal/decisions',{...decision,decision:d},manager)));
  expect(results.map(r=>r.status).sort()).toEqual([202,409]);
  await row.reload();
  const status=nextStatus(row.stage,row.decision,101);
  expect((await finish(row,status)).status).toBe(200);
  expect((await finish(row,status)).status).toBe(200);
  expect((await Order.findByPk(id)).status).toBe(status);
  for(const decision of ['approve','reject']){
    const user={name:'Applicant',email:decision+'@example.test'};
    expect((await request('/api/portal/users',user,rep)).status).toBe(403);
    expect((await request('/api/portal/users',{name:'',email:'bad'},manager)).status).toBe(400);
    const r=await request('/api/portal/users',user,manager);
    expect(r.status).toBe(201);
    const account=await r.json();
    expect((await request('/api/portal/users',user,manager)).status).toBe(409);
    const review=await db.models.LabReview.findOne({where:{kind:'user',record:account.id}});
    await register(review);
    await request('/api/portal/decisions',{id:review.id,stage:review.stage,decision},sessions.ADMIN);
    expect((await finish(review,nextStatus(review.stage,decision))).status).toBe(200);
    expect((await request('/api/portal/session',{actor:account.id})).status).toBe(decision==='approve'?200:403);
  }
  const inbox=await (await request('/api/portal/inbox',null,manager)).json();
  expect(inbox.notifications.length).toBeGreaterThanOrEqual(2);
});
