import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('business transactions, authorization and restart persistence', async () => {
  const directory=mkdtempSync(join(tmpdir(),'nexbizos-test-'));
  let child;
  let port;
  async function start() {
    child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'0',NEXBIZOS_DATA_DIR:directory},stdio:['ignore','pipe','pipe']});
    port=await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('Server startup timed out')),10000);
      child.stdout.on('data',chunk=>{const match=/127.0.0.1:(\d+)/.exec(chunk.toString());if(match){clearTimeout(timeout);resolve(match[1]);}});
      child.once('error',reject);
    });
  }
  async function stop() { const done=new Promise(resolve=>child.once('exit',resolve));child.kill();await done; }
  async function call(path,body,cookie='',key=crypto.randomUUID()) {
    const response=await fetch(`http://127.0.0.1:${port}${path}`,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','Cookie':cookie,'Idempotency-Key':key},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  const okay=response=>{assert.equal(response.status,200,JSON.stringify(response.data));return response.data;};
  try {
    await start();
    assert.equal((await call('/api/state')).status,401);
    const registration=await call('/api/register',{business:'Regression shop',name:'Owner',email:'owner@example.test',password:'Secure phrase 2026',currency:'NGN'});
    okay(registration);const owner=registration.cookie;
    const p=okay(await call('/api/products',{name:'Product',sku:'SKU-1',price:1000,cost:601,quantity:3,reorder:2},owner));
    const customer=okay(await call('/api/customers',{name:'Customer'},owner));
    const key=crypto.randomUUID();const order={items:[{product:p.id,quantity:2}],paid:1000,customer:customer.id};
    const sale=okay(await call('/api/sales',order,owner,key));
    assert.equal(okay(await call('/api/sales',order,owner,key)).id,sale.id);
    assert.equal((await call('/api/sales',{...order,paid:0},owner,key)).status,409);
    assert.equal((await call('/api/sales',order,owner)).status,400);
    let state=okay(await call('/api/state',undefined,owner));
    assert.equal(state.products[0].stock,1);assert.equal(state.sales.length,1);
    assert.equal(state.accounts.reduce((sum,a)=>sum+a.balance,0),0);
    okay(await call('/api/payments',{sale:sale.id,amount:1000},owner));
    assert.equal((await call('/api/payments',{sale:sale.id,amount:1},owner)).status,400);
    const purchase=okay(await call('/api/purchases',{product:p.id,quantity:2,cost:602,supplier:'Supplier'},owner));
    assert.equal((await call('/api/purchases/receive',{id:purchase.id},owner)).status,400);
    okay(await call('/api/team',{name:'Cashier',email:'cashier@example.test',password:'Cashier phrase 2026',role:'cashier'},owner));
    const cashier=(await call('/api/login',{email:'cashier@example.test',password:'Cashier phrase 2026'})).cookie;
    assert.equal((await call('/api/purchases/approve',{id:purchase.id},cashier)).status,403);
    assert.equal((await call('/api/products',{name:'Denied'},cashier)).status,403);
    okay(await call('/api/purchases/approve',{id:purchase.id},owner));
    okay(await call('/api/purchases/receive',{id:purchase.id},owner));
    assert.equal((await call('/api/purchases/receive',{id:purchase.id},owner)).status,400);
    const foreign=(await call('/api/register',{business:'Other business',name:'Other',email:'other@example.test',password:'Another phrase 2026'})).cookie;
    assert.equal((await call('/api/sales',{items:[{product:p.id,quantity:1}],paid:1000},foreign)).status,404);
    assert.equal((await call('/api/returns',{sale:sale.id},foreign)).status,404);
    assert.equal(okay(await call('/api/state',undefined,foreign)).products.length,0);
    const cashSale=okay(await call('/api/sales',{items:[{product:p.id,quantity:3}],paid:3000},owner));
    state=okay(await call('/api/state',undefined,owner));assert.equal(state.products[0].stock,0);
    assert.equal(state.accounts.find(a=>a.account==='inventory').balance,0);
    okay(await call('/api/returns',{sale:cashSale.id},owner));
    assert.equal((await call('/api/returns',{sale:cashSale.id},owner)).status,400);
    okay(await call('/api/expenses',{description:'Delivery',amount:100},owner));
    const task=okay(await call('/api/tasks',{title:'Count stock'},owner));
    okay(await call('/api/tasks/complete',{id:task.id},owner));
    state=okay(await call('/api/state',undefined,owner));
    assert.equal(state.products[0].stock,3);
    assert.equal(state.products[0].value,state.accounts.find(a=>a.account==='inventory').balance);
    assert.equal(state.accounts.reduce((sum,a)=>sum+a.balance,0),0);
    assert.equal(state.tasks[0].status,'done');
    // Fully paid credit returns must reverse both collections and original credit.
    okay(await call('/api/returns',{sale:sale.id},owner));
    state=okay(await call('/api/state',undefined,owner));
    assert.equal(state.accounts.find(a=>a.account==='receivables').balance,0);
    assert.equal(state.accounts.find(a=>a.account==='sales').balance,0);
    assert.equal(state.products[0].stock,5);
    const last=okay(await call('/api/products',{name:'Last unit',sku:'LAST',price:500,cost:100,quantity:1,reorder:0},owner));
    const competing=await Promise.all([call('/api/sales',{items:[{product:last.id,quantity:1}],paid:500},owner),call('/api/sales',{items:[{product:last.id,quantity:1}],paid:500},owner)]);
    assert.deepEqual(competing.map(r=>r.status).sort(),[200,400]);
    const beforeRollback=okay(await call('/api/state',undefined,owner));
    assert.equal((await call('/api/sales',{items:[{product:p.id,quantity:1},{product:last.id,quantity:1}],paid:1500},owner)).status,400);
    const afterRollback=okay(await call('/api/state',undefined,owner));
    assert.deepEqual(afterRollback.products,beforeRollback.products);
    assert.deepEqual(afterRollback.accounts,beforeRollback.accounts);
    assert.equal((await call('/api/export',undefined,cashier)).status,403);
    const exported=okay(await call('/api/export',undefined,owner));assert.ok(exported.ledger.length>0);assert.ok(exported.movements.length>0);
    const backupPath=join(directory,'backup.sqlite');
    execFileSync(process.execPath,['scripts/backup.mjs',backupPath],{env:{...process.env,NEXBIZOS_DATA_DIR:directory},stdio:'pipe'});
    const {DatabaseSync}=await import('node:sqlite');
    const restored=new DatabaseSync(backupPath,{readOnly:true});
    assert.equal(restored.prepare('SELECT COUNT(*) AS count FROM ledger').get().count,exported.ledger.length);
    assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    restored.close();
    assert.equal((await call('/api/password',{currentPassword:'wrong password',password:'Updated owner phrase'},owner)).status,403);
    const changed=await call('/api/password',{currentPassword:'Secure phrase 2026',password:'Updated owner phrase'},owner);
    okay(changed);
    assert.equal((await call('/api/state',undefined,owner)).status,401);
    const activeOwner=changed.cookie;
    const member=okay(await call('/api/state',undefined,activeOwner)).team.find(u=>u.role==='cashier');
    okay(await call('/api/team/disable',{id:member.id},activeOwner));
    assert.equal((await call('/api/state',undefined,cashier)).status,401);
    assert.equal((await call('/api/login',{email:'cashier@example.test',password:'Cashier phrase 2026'})).status,401);
    await stop();await start();
    const persisted=okay(await call('/api/state',undefined,activeOwner));assert.equal(persisted.sales.length,3);assert.equal(persisted.products.find(product=>product.id===p.id).stock,5);
    okay(await call('/api/logout',{},activeOwner));assert.equal((await call('/api/state',undefined,activeOwner)).status,401);
  } finally {if(child?.exitCode===null)await stop();rmSync(directory,{recursive:true,force:true});}
});
