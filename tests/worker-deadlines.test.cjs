const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {createComputer}=require('../backend/computer.cjs');
const {createHermesTaskEngine}=require('../backend/hermes-task-engine.cjs');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'stonic-deadlines-'));
 for(const rel of ['runtime/desktop/resources/computer-runtime/venv/Scripts/python.exe','features/computer/runner.py','runtime/desktop/resources/hermes-runtime/python/python.exe','runtime/desktop/resources/hermes-runtime/src/hermes_cli/__init__.py','runtime/desktop/resources/hermes-runtime/venv/Lib/site-packages/.fixture','backend/hermes-task-worker.py']){const file=path.join(root,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'');}
 t.after(()=>{assert.ok(path.relative(os.tmpdir(),root).startsWith('stonic-deadlines-'));fs.rmSync(root,{recursive:true,force:true});});
 const children=[];
 const spawnImpl=()=>{const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.writes=[];child.stdin.on('data',value=>child.writes.push(value.toString()));child.kill=()=>{child.killed=true;};child.exitCode=null;child.killed=false;children.push(child);return child;};
 return {root,dataDir:path.join(root,'data'),children,spawnImpl};
}
function computer(f,options={}){return createComputer({...f,getConfig:()=>({key:'fixture-secret',baseUrl:'https://fixture.example/v1',plannerModel:'planner',groundingModel:'grounder'}),...options});}
test('desktop startup and execution timeouts close only their own worker',async t=>{
 const f=fixture(t),c=computer(f,{startupTimeoutMs:25,taskTimeoutMs:25});t.after(()=>c.close());
 await c.start({confirmed:true,task:'Silent startup fixture'});await pause(60);
 assert.equal(c.status().running,false);assert.match(c.status().error,/ready in time/);assert.equal(f.children[0].killed,true);
 await c.start({confirmed:true,task:'Silent execution fixture'});f.children[0].emit('error',new Error('Old failure'));
 f.children[1].stdout.write('{"event":"ready"}\n');assert.equal(c.status().error,'');await pause(60);
 assert.match(c.status().error,/time limit/);assert.equal(c.status().running,false);assert.equal(f.children[1].killed,true);
});
test('desktop completion clears deadlines and Stop escalates an unresponsive worker',async t=>{
 const f=fixture(t),c=computer(f,{startupTimeoutMs:100,taskTimeoutMs:30,stopGraceMs:20});t.after(()=>c.close());
 const {task}=await c.start({confirmed:true,task:'Complete normally'});f.children[0].stdout.write('{"event":"ready"}\n');
 f.children[0].stdout.write(JSON.stringify({event:'task_done',id:task.id,status:'done'})+'\n');await pause(65);assert.equal(c.status().error,'');assert.equal(f.children[0].killed,false);c.stop();await pause(30);assert.equal(c.status().error,'');
 await c.start({confirmed:true,task:'Ignore Stop'});f.children[1].stdout.write('{"event":"ready"}\n');c.stop();await pause(55);
 assert.equal(f.children[1].killed,true);assert.match(c.status().error,/did not stop/);
});
test('Hermes startup deadline rejects a silent child and closes its local server',async t=>{
 const f=fixture(t),e=createHermesTaskEngine({...f,getModel:()=> 'fixture-model',complete:async()=>({content:'unused'}),startupTimeoutMs:25});
 await assert.rejects(e.run({prompt:'Fixture',tools:[]}),/did not start in time/);assert.equal(f.children[0].killed,true);
 const start=JSON.parse(f.children[0].writes[0]);await assert.rejects(fetch(start.baseUrl+'/chat/completions'));
});
test('Hermes waits for user review then applies an inactivity deadline',async t=>{
 const f=fixture(t);let release;const waiting=new Promise(resolve=>release=resolve);
 const e=createHermesTaskEngine({...f,getModel:()=> 'fixture-model',complete:async()=>({content:'unused'}),startupTimeoutMs:200,idleTimeoutMs:25});
 const pending=e.run({prompt:'Review fixture',tools:[],onToolCall:()=>waiting});
 // Attach the rejection handler before the deliberately short deadline.
 const result=assert.rejects(pending,/stopped responding/);
 while(!f.children.length)await pause(1);const child=f.children[0];child.stdout.write('{"type":"tool_call","name":"fixture"}\n');
 await pause(65);assert.equal(child.killed,false);release({ok:true});await result;assert.equal(child.killed,true);
});
test('Hermes cancellation aborts a provider even when it never resolves',async t=>{
 const f=fixture(t),controller=new AbortController();let received;
 const started=new Promise(resolve=>received=resolve);
 const e=createHermesTaskEngine({...f,getModel:()=> 'fixture-model',complete:async(_messages,{signal})=>{received(signal);return new Promise(()=>{});}});
 const pending=e.run({prompt:'Cancel fixture',tools:[],signal:controller.signal});const outcome=assert.rejects(pending,/fixture cancelled/);
 while(!f.children.length)await pause(1);const start=JSON.parse(f.children[0].writes[0]);
 const request=fetch(start.baseUrl+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+start.token,'Content-Type':'application/json'},body:'{"messages":[]}'}).catch(()=>null);
 const signal=await started;controller.abort(new Error('fixture cancelled'));await outcome;assert.equal(signal.aborted,true);assert.equal(f.children[0].killed,true);await request;
});

test('Hermes resumes the deadline after approval and aborts stalled tool execution',async t=>{
 const f=fixture(t);let toolSignal;
 const e=createHermesTaskEngine({...f,getModel:()=> 'fixture-model',complete:async()=>({content:'unused'}),startupTimeoutMs:200,idleTimeoutMs:25});
 const pending=e.run({prompt:'Approved stalled tool',tools:[],onToolCall:(_event,context)=>{toolSignal=context.signal;context.resumeDeadline();return new Promise(()=>{});}});
 const outcome=assert.rejects(pending,/stopped responding/);while(!f.children.length)await pause(1);
 f.children[0].stdout.write('{"type":"tool_call","name":"fixture"}\n');await outcome;
 assert.equal(toolSignal.aborted,true);assert.equal(f.children[0].killed,true);
});

test('an old Hermes completion sentinel is rejected instead of reporting task success',async t=>{
 const f=fixture(t),engine=createHermesTaskEngine({...f,getModel:()=> 'fixture-model',complete:async()=>({content:'unused'})});
 const pending=engine.run({prompt:'Fixture',tools:[]}),outcome=assert.rejects(pending,error=>error.code==='hermes_empty_response');
 while(!f.children.length)await pause(1);f.children[0].stdout.write(JSON.stringify({type:'complete',text:'⚠️ No reply: the model returned empty content after retries and any fallback providers.'})+'\n');await outcome;assert.equal(f.children[0].killed,true);
});
test('repeated empty provider answers stop Hermes without exhausting a long retry chain',async t=>{
 const f=fixture(t);let count=0;const engine=createHermesTaskEngine({...f,getModel:()=> 'fixture-model',complete:async()=>{count++;return{message:{role:'assistant',content:''}};}});
 const pending=engine.run({prompt:'Fixture',tools:[]}),outcome=assert.rejects(pending,error=>error.code==='hermes_empty_response');
 while(!f.children.length)await pause(1);const start=JSON.parse(f.children[0].writes[0]),options={method:'POST',headers:{Authorization:'Bearer '+start.token,'Content-Type':'application/json'},body:'{"messages":[]}'};
 const first=await fetch(start.baseUrl+'/chat/completions',options);assert.equal(first.status,502);await first.text();
 await fetch(start.baseUrl+'/chat/completions',options).catch(()=>null);await outcome;assert.equal(count,2);assert.equal(f.children[0].killed,true);
});

for(const allow of [false,true])test('Hermes final status respects the last reviewed action: '+(allow?'success':'declined'),async t=>{
 const f=fixture(t),engine=createHermesTaskEngine({...f,getModel:()=> 'fixture-model',complete:async()=>({content:'unused'})});const pending=engine.run({prompt:'Fixture',tools:[],onToolCall:async()=>allow?{ok:true}:{error:'The user declined this tool action.'}}),outcome=allow?pending:assert.rejects(pending,error=>error.code==='hermes_action_failed'&&/declined/.test(error.message));
 while(!f.children.length)await pause(1);const child=f.children[0];child.stdout.write(JSON.stringify({type:'tool_call',name:'fixture'})+'\n');while(!child.writes.some(line=>line.includes('tool_result')))await pause(1);child.stdout.write(JSON.stringify({type:'complete',text:'A model says finished.'})+'\n');const result=await outcome;if(allow)assert.equal(result,'A model says finished.');
});
