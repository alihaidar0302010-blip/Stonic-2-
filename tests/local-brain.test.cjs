'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process');
const {createLocalBrain,compactMessages,ARTIFACT,calculate}=require('../backend/local-brain.cjs');
test('simple arithmetic uses exact local calculation without interpreting code or unrelated text',async()=>{
 for(const [input,expected]of [['What is 17 times 23? Answer with only the number.','391'],['0.1 + 0.2','0.1 + 0.2 = 0.3.'],['Calculate -12 multiplied by 8','-12 × 8 = -96.'],['What is 2 plus 2? Answer in one short sentence.','2 + 2 = 4.'],['1 divided by 3','1 ÷ 3 ≈ 0.333333333333.'],['9 / 0','Division by zero is undefined.'],['999999999999999999 times 9','999999999999999999 × 9 = 8999999999999999991.']])assert.equal(calculate(input),expected);
 for(const input of ['My phone is 17-23.','Read file 17-23.txt','17+23; process.exit()','What is 17 times 23 and open a file?','What is 17 times 23 in the article?'])assert.equal(calculate(input),null);
 const brain=createLocalBrain({root:os.tmpdir(),dataDir:path.join(os.tmpdir(),'stonic-no-model-calculator')});
 const result=await brain.complete([{role:'user',content:'What is 17 times 23? Answer in one sentence.'}]);assert.equal(result.builtin,'calculator');assert.match(result.content,/391/);assert.equal(result.usage.total_tokens,0);assert.equal(brain.status().running,false);
});
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-local-test-')),artifact={...ARTIFACT,bytes:1},dataDir=path.join(root,'data');
 await fs.mkdir(path.join(root,'runtime','local-brain',artifact.runtime),{recursive:true});await fs.writeFile(path.join(root,'runtime','local-brain',artifact.runtime,'llama-server.exe'),'fixture');
 await fs.mkdir(path.join(root,'models','local-brain'),{recursive:true});await fs.writeFile(path.join(root,'models','local-brain',artifact.file),'x');
 let spawns=0,threads=3,lastRequest;const fetchImpl=async(url,options)=>{if(url.endsWith('/v1/chat/completions'))lastRequest=JSON.parse(options.body);return fetch(url,options);};
 const spawnImpl=(_exe,args,options)=>{spawns++;return spawn(process.execPath,[path.join(__dirname,'local-brain-runner-fixture.cjs'),args[args.indexOf('--port')+1],args[args.indexOf('--api-key-file')+1]],options);};
 const options={root,dataDir,artifact,spawnImpl,fetchImpl,startupTimeoutMs:5000,getSettings:()=>({localBrainThreads:threads})},brain=createLocalBrain(options);
 t.after(async()=>{await brain.close();});return{root,dataDir,brain,options,get lastRequest(){return lastRequest;},get spawns(){return spawns;},set threads(value){threads=value;}};
}
test('offline input keeps recent turns within budget and rejects image input',()=>{
 const input=Array.from({length:20},(_,i)=>({role:i%2?'assistant':'user',content:'turn '+i+' '+('a'.repeat(500))}));input.push({role:'user',content:'latest'});
 const packed=compactMessages(input,{system:'s'.repeat(5000)});assert.equal(packed.truncated,true);assert.equal(packed.messages[0].content.length,2600);assert.equal(packed.messages.at(-1).content,'latest');assert.ok(packed.messages.length<=7);
 assert.throws(()=>compactMessages([{role:'user',content:'hello'},{role:'user',content:[{type:'image_url'}]}]),/handles text/);
});
test('runner coalesces start, streams answers, counts context and keeps auth out of public status',async t=>{
 const f=await fixture(t);await Promise.all([f.brain.start(),f.brain.start()]);assert.equal(f.spawns,1);assert.equal(f.brain.status().ready,true);
 const chunks=[],result=await f.brain.complete([{role:'user',content:'Hello'}],{system:'Offline',onDelta:text=>chunks.push(text)});
 assert.equal(result.content,'Local answer');assert.deepEqual(chunks,['Local ','answer']);assert.equal(result.usage.completion_tokens,2);assert.equal(result.finishReason,'stop');assert.equal(result.local,true);
 assert.equal((await f.brain.complete([{role:'user',content:'What is 17 times 23?'}],{calculator:false})).content,'Local answer','health and benchmark checks must actually use the model');
 const key=(await fs.readFile(path.join(f.dataDir,'local-brain','runner.key'),'utf8')).trim();assert.ok(!JSON.stringify(f.brain.status()).includes(key));assert.ok(!JSON.stringify(f.brain.connection()).includes(key));
 const crowded=await f.brain.complete([{role:'user',content:'KEEP_THE_USER_TASK: '+('中'.repeat(2200))}],{system:'system'.repeat(400)});assert.equal(crowded.contextShortened,true);assert.match(f.lastRequest.messages.at(-1).content,/KEEP_THE_USER_TASK/);
});
test('another manager adopts only the authenticated runner and can stop it',async t=>{
 const f=await fixture(t);await f.brain.start();const pid=f.brain.status().pid,second=createLocalBrain(f.options);await second.start();assert.equal(second.status().pid,pid);assert.equal(f.spawns,1);await second.stop();assert.equal(second.status().running,false);
});
test('local generation queues overlap, honors cancellation and recovers after failure',async t=>{
 const f=await fixture(t);await f.brain.start();const controller=new AbortController(),pending=f.brain.complete([{role:'user',content:'SLOW'}],{signal:controller.signal});
 const queued=f.brain.complete([{role:'user',content:'Overlap'}]);controller.abort();await assert.rejects(pending);assert.equal((await queued).content,'Local answer');assert.equal(f.brain.status().busy,false);
 await assert.rejects(f.brain.complete([{role:'user',content:'EMPTY'}]),/empty answer/);await assert.rejects(f.brain.complete([{role:'user',content:'BROKEN'}]),/incomplete or empty/);
 assert.equal((await f.brain.complete([{role:'user',content:'Recover'}])).content,'Local answer');
});
test('missing model and changed CPU settings are explicit errors',async t=>{
 const f=await fixture(t);await f.brain.start();f.threads=4;await assert.rejects(f.brain.start(),/Stop the offline brain/);await f.brain.stop();await f.brain.start();assert.equal(f.brain.status().activeThreads,4);await f.brain.stop();
 await fs.unlink(path.join(f.root,'models','local-brain',ARTIFACT.file));await assert.rejects(f.brain.start(),/not downloaded/);
});
test('stopping queued requests before admission never starts a new runner',async t=>{
 const f=await fixture(t),one=f.brain.complete([{role:'user',content:'First queued request'}]),two=f.brain.complete([{role:'user',content:'Second queued request'}]);const settled=Promise.allSettled([one,two]);await f.brain.stop();assert.ok((await settled).every(item=>item.status==='rejected'));assert.equal(f.spawns,0);assert.equal(f.brain.status().busy,false);assert.equal(f.brain.status().queued,0);
});
