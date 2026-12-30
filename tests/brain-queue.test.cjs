'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process');
const {createLocalBrain,ARTIFACT}=require('../backend/local-brain.cjs');
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-priority-brain-')),artifact={...ARTIFACT,bytes:1},dataDir=path.join(root,'data'),routes=[],order=[];
 await fs.mkdir(path.join(root,'runtime','local-brain',artifact.runtime),{recursive:true});await fs.writeFile(path.join(root,'runtime','local-brain',artifact.runtime,'llama-server.exe'),'fixture');await fs.mkdir(path.join(root,'models','local-brain'),{recursive:true});await fs.writeFile(path.join(root,'models','local-brain',artifact.file),'x');
 const brain=createLocalBrain({root,dataDir,artifact,startupTimeoutMs:5000,spawnImpl:(_exe,args,options)=>spawn(process.execPath,[path.join(__dirname,'local-brain-runner-fixture.cjs'),args[args.indexOf('--port')+1],args[args.indexOf('--api-key-file')+1]],options),fetchImpl:async(url,options)=>{routes.push(new URL(url).pathname);if(url.endsWith('/v1/chat/completions'))order.push(JSON.parse(options.body).messages.at(-1).content);return fetch(url,options);}});t.after(()=>brain.close());return{brain,routes,order};
}
test('voice gets the next slot ahead of queued tasks and background work without interrupting active inference',async t=>{
 const {brain,order}=await fixture(t);let first;const ready=new Promise(resolve=>first=resolve),active=brain.complete([{role:'user',content:'SLOW active'}],{priority:'task',onDelta:()=>first()});await ready;
 const background=brain.complete([{role:'user',content:'Background'}],{priority:'background'}),task=brain.complete([{role:'user',content:'Task'}],{priority:'task'}),voice=brain.complete([{role:'user',content:'Urgent voice'}],{priority:'voice'});
 await assert.rejects(brain.complete([{role:'user',content:'Overflow'}]),error=>error.code==='local_brain_busy');const results=await Promise.all([active,background,task,voice]);assert.deepEqual(order,['SLOW active','Urgent voice','Task','Background']);assert.ok(results[3].performance.queueWaitMs>0);assert.ok(results[3].performance.endToEndMs>=results[3].performance.queueWaitMs);assert.equal(brain.status().queued,0);
});
test('a verified warm runner skips repeated model probes and cancellation removes an urgent queued request',async t=>{
 const {brain,routes,order}=await fixture(t);await brain.start();const probes=routes.filter(x=>x==='/v1/models').length;await brain.complete([{role:'user',content:'Warm first'}]);await brain.complete([{role:'user',content:'Warm second'}]);assert.equal(routes.filter(x=>x==='/v1/models').length,probes);
 let first;const ready=new Promise(resolve=>first=resolve),active=brain.complete([{role:'user',content:'SLOW active'}],{onDelta:()=>first()});await ready;const controller=new AbortController(),pending=brain.complete([{role:'user',content:'Cancelled voice'}],{priority:'voice',signal:controller.signal});controller.abort();await assert.rejects(pending);await active;assert.ok(!order.includes('Cancelled voice'));assert.equal(brain.status().queued,0);
});
