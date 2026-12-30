'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),fsSync=require('node:fs'),os=require('node:os'),path=require('node:path'),{once}=require('node:events');
const {createPreviewServer}=require('../preview.cjs');
async function app(t){
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-offline-integration-'));let cloudCalls=0,localCalls=0,failLocal=false,ready=false,available=true;
 const providerSecretsStore={encryptionAvailable:()=>true,readObject:file=>JSON.parse(Buffer.from(fsSync.readFileSync(file,'utf8'),'base64').toString('utf8')),writeObject(file,value){fsSync.mkdirSync(path.dirname(file),{recursive:true});fsSync.writeFileSync(file,Buffer.from(JSON.stringify(value)).toString('base64'));}};
 const localBrainFactory=()=>({status:()=>({installed:available,ready,running:ready,model:'Qwen fixture',modelId:'stonic-local',threads:3,modelPath:'D:/fixture.gguf'}),start:async()=>{if(!available)throw Object.assign(Error('Missing local model'),{status:409});ready=true;return{ready};},stop:async()=>{ready=false;return{ready};},close:async()=>{ready=false;},complete:async(messages,options)=>{localCalls++;options.signal?.throwIfAborted();if(failLocal)throw Object.assign(Error('Fixture local failure'),{status:503});options.onDelta?.('Local ');await new Promise(r=>setTimeout(r,20));options.onDelta?.('fixture');return{content:'Local fixture',local:true,usage:{prompt_tokens:18,completion_tokens:2,total_tokens:20},finishReason:'stop',contextShortened:false,performance:{firstTokenMs:1,totalMs:20,endToEndMs:21}};}});
 const a=createPreviewServer({dataDir,providerSecretsStore,localBrainFactory,fetchImpl:async()=>{cloudCalls++;throw Error('Cloud must not be used by offline chat');}});a.server.listen(0,'127.0.0.1');await once(a.server,'listening');
 const url='http://127.0.0.1:'+a.server.address().port,request=async(route,method='GET',body,auth=true)=>{const response=await fetch(url+'/api/'+route,{method,headers:{...(auth?{'x-workspace-token':a.workspace.token}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:response.status,data:await response.json()};};
 t.after(async()=>{await a.workspace.close();a.server.closeAllConnections();await new Promise(r=>a.server.close(r));await a.workspace.flush();});
 return{...a,request,dataDir,get cloudCalls(){return cloudCalls;},get localCalls(){return localCalls;},set failLocal(v){failLocal=v;},set available(v){available=v;}};
}
test('offline default answers without cloud credentials, preserves provider settings, and streams only its request ID',async t=>{
 const a=await app(t);await a.request('settings','POST',{model:'saved-online-model',apiKey:'fixture-saved-secret'});await a.request('features/settings','PATCH',{autoMemory:true,semanticRecall:true});
 const events=[];a.workspace.features.events.subscribe(e=>events.push(e));
 assert.equal((await a.request('features/local-brain/configure','POST',{brainMode:'offline',threads:3,maxTokens:160})).status,200);
 const state=(await a.request('state')).data;assert.equal(state.settings.model,'stonic-local');assert.equal(state.settings.configured,true);assert.equal(state.settings.apiModel,'saved-online-model');assert.equal(state.settings.hasKey,true);
 const requestId='5b595853-a747-4841-9692-ff1697903994';const answer=await a.request('chat','POST',{message:'Explain caching briefly.',requestId});assert.equal(answer.status,200);assert.equal(answer.data.message.content,'Local fixture');assert.equal(answer.data.message.local,true);assert.equal(answer.data.state.contextMetrics[answer.data.chatId].contextLimit,2048);
 assert.deepEqual(events.filter(e=>e.type==='assistant.delta').map(e=>[e.data.requestId,e.data.text]),[[requestId,'Local '],[requestId,'Local fixture']]);assert.equal(a.localCalls,1);assert.equal(a.cloudCalls,0);
 const saved=JSON.parse(await fs.readFile(path.join(a.dataDir,'features.json'),'utf8'));assert.equal(saved.settings.brainMode,'offline');assert.equal(saved.settings.autoMemory,true);assert.equal(saved.settings.semanticRecall,true);
 await a.request('features/local-brain/configure','POST',{brainMode:'online',threads:3,maxTokens:160});assert.equal((await a.request('state')).data.settings.model,'saved-online-model');assert.equal(a.cloudCalls,0);
});
test('local commands need no inference; images and local failures never fall back to cloud',async t=>{
 const a=await app(t);await a.request('features/local-brain/configure','POST',{brainMode:'offline',threads:3,maxTokens:160});
 const reminder=await a.request('chat','POST',{message:'Remind me to drink water after 5 minutes.'});assert.equal(reminder.status,200);assert.match(reminder.data.message.content,/Reminder set/);assert.equal(a.localCalls,0);
 const command=await a.request('chat','POST',{message:'Open the God Eye.'});assert.equal(command.status,200);assert.equal(a.localCalls,0);
 const image=await a.request('chat','POST',{message:'Describe this photo.',attachments:[{type:'image',name:'fixture.png',data:'data:image/png;base64,aGVsbG8='}]});assert.equal(image.status,400);assert.match(image.data.error,/not a valid image/);assert.equal(a.localCalls,0);
 a.failLocal=true;const failed=await a.request('chat','POST',{message:'Tell me a fact.'});assert.equal(failed.status,503);assert.match(failed.data.error,/Fixture local failure/);assert.equal(a.cloudCalls,0);
});
test('offline controls enforce owner authentication and validate settings before selecting a missing model',async t=>{
 const a=await app(t);const denied=await a.request('features/local-brain/start','POST',{},false);assert.notEqual(denied.status,200);
 assert.equal((await a.request('features/local-brain/configure','POST',{brainMode:'offline',threads:7,maxTokens:160})).status,400);
 a.available=false;assert.equal((await a.request('features/local-brain/configure','POST',{brainMode:'offline',threads:3,maxTokens:160})).status,409);assert.equal((await a.request('features/status')).data.brainMode,'online');assert.equal(a.cloudCalls,0);
});
