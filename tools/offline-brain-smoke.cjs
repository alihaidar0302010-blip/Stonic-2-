'use strict';
// Manual integration check: real local model, isolated profile, all cloud fetches blocked.
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
(async()=>{
 // The test owns only its temporary runner. Never stop an owner's loaded brain.
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-real-offline-'));let cloudAttempts=0;
 const app=require('../preview.cjs').createPreviewServer({dataDir,fetchImpl:async()=>{cloudAttempts++;throw Error('External provider access is blocked for this test');}});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+app.server.address().port,report={at:new Date().toISOString(),checks:[]};
 const api=async(route,body)=>{const response=await fetch(url+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:response.status,data:await response.json()};};
 try{
  assert.equal((await api('features/local-brain/configure',{brainMode:'offline',threads:3,maxTokens:96})).status,200);
  const answer=await api('chat',{message:'What is 17 times 23? Answer in one sentence.'});assert.equal(answer.status,200);assert.match(answer.data.message.content,/391/);report.checks.push({name:'exact offline arithmetic through Stonic chat',content:answer.data.message.content,...answer.data.message.performance});
  const remembered=await api('chat',{message:'My project code is Cedar42. Acknowledge briefly.'});assert.equal(remembered.status,200);
  const recall=await api('chat',{chatId:remembered.data.chatId,message:'What is my project code? Answer briefly.'});assert.equal(recall.status,200);assert.match(recall.data.message.content,/Cedar\s*42/i);report.checks.push({name:'same-chat recall',content:recall.data.message.content,...recall.data.message.performance});
  const urdu=await api('chat',{message:'اردو میں ایک مختصر سلام کہیں۔'});assert.equal(urdu.status,200);assert.match(urdu.data.message.content,/[\u0600-\u06ff]/);report.checks.push({name:'Urdu',content:urdu.data.message.content,...urdu.data.message.performance});
  const id=crypto.randomUUID();let cancelling;
  const off=app.workspace.features.events.subscribe(event=>{if(event.type==='assistant.delta'&&event.data.chatId===id&&!cancelling)cancelling=api('cancel',{id});});
  const stopped=await api('chat',{chatId:id,requestId:crypto.randomUUID(),message:'Explain in detail how a CPU works.'});off();await cancelling;assert.equal(stopped.status,499);
  const recover=await api('chat',{message:'Reply with exactly the word recovered.'});assert.equal(recover.status,200);assert.match(recover.data.message.content,/recovered/i);report.checks.push({name:'cancel and recover actual inference',content:recover.data.message.content,...recover.data.message.performance});
  const longHistory=[];for(let i=0;i<8;i++)longHistory.push({role:'user',content:'Earlier unrelated example '+i+': '+('漢'.repeat(900))},{role:'assistant',content:'Noted.'});
  longHistory.push({role:'user',content:'What is 17 times 23? Answer with only the number.'});
  const bounded=await app.workspace.features.localBrain.complete(longHistory,{system:'You are Stonic. Answer the latest question briefly.',maxTokens:64});
  assert.match(bounded.content,/391/);assert.equal(bounded.builtin,'calculator');report.checks.push({name:'arithmetic stays exact despite noisy history',content:bounded.content,builtin:bounded.builtin,...bounded.performance});
  longHistory.at(-1).content='Repeat exactly this project code: Cedar42.';
  const contextual=await app.workspace.features.localBrain.complete(longHistory,{system:'You are Stonic. Answer the latest question briefly.',maxTokens:64});
  assert.match(contextual.content,/Cedar\s*42/i);assert.equal(contextual.contextShortened,true);assert.ok(contextual.usage.prompt_tokens>0&&contextual.usage.prompt_tokens<=2048-64-64);report.checks.push({name:'real model handles bounded mixed-script history',content:contextual.content,inputTokens:contextual.usage.prompt_tokens,contextShortened:contextual.contextShortened,...contextual.performance});
  const beforeReload=app.workspace.features.localBrain.status().pid;assert.ok(beforeReload);await app.workspace.features.localBrain.stop();assert.equal(app.workspace.features.localBrain.status().running,false);
  const reloaded=await api('chat',{message:'Reply with exactly the word ready.'});assert.equal(reloaded.status,200);assert.match(reloaded.data.message.content,/ready/i);assert.ok(app.workspace.features.localBrain.status().ready);report.checks.push({name:'unload and automatic reload',content:reloaded.data.message.content,...reloaded.data.message.performance});
  assert.equal(cloudAttempts,0);report.cloudAttempts=cloudAttempts;report.passed=true;await fs.writeFile(path.join(root,'data','benchmarks','offline-brain-smoke-20261106.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{await app.workspace.close();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));await app.workspace.flush();}
})().catch(error=>{console.error(error);process.exitCode=1;});
