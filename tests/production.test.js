import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('production origin, secure sessions, invalid bodies and registration controls',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'nexbizos-production-'));
  let child;
  async function start(extra={}) {
    child=spawn(process.execPath,['server.js'],{env:{...process.env,NODE_ENV:'production',PORT:'0',NEXBIZOS_ORIGIN:'https://example.test',NEXBIZOS_DATA_DIR:directory,...extra},stdio:['ignore','pipe','pipe']});
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Production server startup timed out')),10000);
      child.stdout.on('data',chunk=>{const match=/127.0.0.1:(\d+)/.exec(chunk.toString());if(match){clearTimeout(timer);resolve(`http://127.0.0.1:${match[1]}`);}});
      child.once('error',error=>{clearTimeout(timer);reject(error);});
      child.once('exit',()=>{clearTimeout(timer);reject(new Error('Production server exited before startup'));});
    });
  }
  async function stop(){const done=new Promise(resolve=>child.once('exit',resolve));child.kill();await done;}
  try {
    let base=await start();
    const health=await fetch(base+'/healthz');assert.equal(health.status,200);assert.equal(health.headers.get('cache-control'),'no-store');assert.deepEqual(await health.json(),{status:'ok'});
    const manifestResponse=await fetch(base+'/manifest.webmanifest');
    assert.match(manifestResponse.headers.get('content-type'),/manifest\+json/);
    const manifest=await manifestResponse.json();
    assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/?mode=pos');
    for(const icon of manifest.icons) {
      const image=await fetch(base+icon.src);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');
    }
    const worker=await fetch(base+'/sw.js');assert.equal(worker.status,200);assert.equal(worker.headers.get('cache-control'),'no-cache');
    assert.equal((await fetch(base+'/receipt.js')).status,200);
    const registration={business:'Production test',name:'Owner',email:'production@example.test',password:'Production test phrase'};
    const send=(body,origin='https://example.test')=>fetch(base+'/api/register',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(body)});
    assert.equal((await send(registration,'https://malicious.test')).status,403);
    assert.equal((await send(null)).status,400);
    const response=await send(registration);assert.equal(response.status,200);
    assert.match(response.headers.get('set-cookie'),/; Secure/);
    assert.match(response.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
    assert.equal(response.headers.get('strict-transport-security'),'max-age=31536000');
    assert.equal((await send(registration)).status,409);
    await stop();base=await start({NEXBIZOS_ALLOW_REGISTRATION:'0'});
    assert.equal((await send({...registration,email:'closed@example.test'})).status,403);
    await stop();
    await assert.rejects(start({NEXBIZOS_ORIGIN:'http://example.test'}),/exited before startup/);
    await assert.rejects(start({NEXBIZOS_DATA_DIR:'.data'}),/exited before startup/);
  } finally {if(child?.exitCode===null)await stop();rmSync(directory,{recursive:true,force:true});}
});
