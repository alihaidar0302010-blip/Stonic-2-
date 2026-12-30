const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{once}=require('node:events');
const {createPreviewServer}=require('../preview.cjs');
const {createOriginalVoice}=require('../backend/original-voice.cjs');

async function app(t){
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-recovery-routes-'));
 let enginesStarted=0,providerCalls=0;
 const instance=createPreviewServer({dataDir,
  fetchImpl:async()=>{providerCalls++;throw new Error('A route fixture must not contact a provider.');},
  voiceFactory:options=>createOriginalVoice({...options,spawnImpl(){enginesStarted++;throw new Error('A route fixture must not start the voice engine.');}}),
 });
 instance.server.listen(0,'127.0.0.1');await once(instance.server,'listening');
 const url='http://127.0.0.1:'+instance.server.address().port;
 const request=async(route,{input,method=input===undefined?'GET':'POST',headers={},authenticated=true}={})=>{
  const response=await fetch(url+'/api/'+route,{method,headers:{'Content-Type':'application/json',...(authenticated?{'x-workspace-token':instance.workspace.token}:{}),...headers},...(input===undefined?{}:{body:JSON.stringify(input)})});
  return{status:response.status,data:await response.json()};
 };
 t.after(async()=>{await instance.workspace.close();instance.server.closeAllConnections();await new Promise(resolve=>instance.server.close(resolve));await instance.workspace.flush();assert.equal(enginesStarted,0);assert.equal(providerCalls,0);await fs.rm(dataDir,{recursive:true,force:true});});
 return{...instance,url,dataDir,request};
}
function nativeSecret(t){
 const previous=process.env.STONIC_NATIVE_SECRET;
 process.env.STONIC_NATIVE_SECRET='fixture-native-route-secret';
 t.after(()=>{if(previous===undefined)delete process.env.STONIC_NATIVE_SECRET;else process.env.STONIC_NATIVE_SECRET=previous;});
 return{'x-native-secret':process.env.STONIC_NATIVE_SECRET};
}

test('original voice sheet routes load without a key and reject unsupported or invalid changes',async t=>{
 const a=await app(t);
 assert.equal((await a.request('features/voice/original/ui',{input:{command:'voice-beta:get-config'},authenticated:false})).status,401);
 const config=await a.request('features/voice/original/ui',{input:{command:'voice-beta:get-config'}});
 assert.equal(config.status,200);assert.equal(config.data.ok,true);assert.equal(config.data.ready,false);assert.equal(config.data.keys.gemini.set,false);assert.ok(config.data.missing.includes('gemini_key'));
 assert.equal(config.data.cloud.available,false);assert.equal(config.data.stayQuietAvailable,false);
 const unsupported=await a.request('features/voice/original/ui',{input:{command:'voice-beta:start'}});
 assert.equal(unsupported.status,200);assert.equal(unsupported.data.ok,false);assert.equal(unsupported.data.code,'unsupported_voice_action');
 await a.request('features/settings',{method:'PATCH',input:{voiceMode:'compatible'}});
 const invalid=await a.request('features/voice/original/ui',{input:{command:'voice-beta:save-config',input:{mode:'cloud'}}});
 assert.equal(invalid.data.ok,false);assert.equal(invalid.data.code,'cloud_unavailable');
 assert.equal((await a.request('features/status')).data.settings.voiceMode,'compatible');
});

test('saving an incomplete original voice profile selects original voice and persists settings without starting audio',async t=>{
 const a=await app(t);
 await a.request('settings',{input:{model:'fixture-chat',apiKey:'fixture-provider-only-key'}});
 await a.request('features/settings',{method:'PATCH',input:{voiceMode:'compatible'}});
 const saved=await a.request('features/voice/original/ui',{input:{command:'voice-beta:save-config',input:{mode:'custom',provider:'stonic',voice:'live',thinking:'high',responsePauseMs:'1000',keys:{}}}});
 assert.equal(saved.status,200);assert.equal(saved.data.ok,true);assert.equal(saved.data.ready,false);assert.equal(saved.data.voice,'live');assert.equal(saved.data.thinking,'high');assert.equal(saved.data.keys.gemini.set,false);assert.equal(saved.data.tuning.responsePauseMs,'1000');
 assert.equal((await a.request('features/status')).data.settings.voiceMode,'original');
 await a.workspace.flush();
 const settings=JSON.parse(await fs.readFile(path.join(a.dataDir,'features.json'),'utf8'));
 const profile=JSON.parse(await fs.readFile(path.join(a.dataDir,'original-voice-profile.json'),'utf8'));
 assert.equal(settings.settings.voiceMode,'original');assert.equal(profile.engine,'live');assert.equal(profile.thinking,'high');assert.ok(!JSON.stringify(profile).includes('fixture-provider-only-key'));
});

test('Awareness routes require workspace access and native signals require the separate native secret',async t=>{
 const headers=nativeSecret(t),a=await app(t);
 assert.equal((await a.request('features/awareness/status',{authenticated:false})).status,401);
 assert.equal((await a.request('features/awareness/snapshot',{authenticated:false})).status,401);
 assert.equal((await a.request('features/awareness/status')).data.reason,'off');
 const fixture={originalSnapshot:{running:true,focusWatcher:true,active:{app:'fixture-code.exe',title:'Fixture project'},idleSeconds:0}};
 assert.equal((await a.request('features/native/context',{input:fixture})).status,403);
 assert.equal((await a.request('features/native/context',{input:fixture,headers:{'x-native-secret':'wrong-fixture-secret'}})).status,403);
 assert.equal((await a.request('features/native/context',{input:fixture,headers})).status,200);
 assert.equal((await a.request('features/awareness/snapshot')).data.active,null,'Off must discard incoming desktop context.');
 await a.request('features/settings',{method:'PATCH',input:{awareness:true}});
 await a.request('features/native/context',{input:fixture,headers});
 const snapshot=(await a.request('features/awareness/snapshot')).data;
 assert.equal(snapshot.running,true);assert.equal(snapshot.focusWatcher,true);assert.equal(snapshot.active.title,'Fixture project');assert.equal(snapshot.status.reason,'local');
 assert.equal(snapshot.status.provider,'gemini');
 await a.request('features/native/context',{input:{originalSnapshot:{...fixture.originalSnapshot,active:{app:'chrome.exe',title:'Fixture vault — Incognito'}}},headers});
 assert.equal((await a.request('features/awareness/snapshot')).data.active.title,'(private)');
 await a.request('features/native/context',{input:{originalSnapshot:{...fixture.originalSnapshot,micInCallBy:'zoom.exe'}},headers});
 assert.equal((await a.request('features/awareness/status')).data.callHold,true);
 await a.request('features/native/context',{input:{originalSnapshot:{...fixture.originalSnapshot,idleSeconds:240,screenAwake:true}},headers});
 const watching=(await a.request('features/awareness/snapshot')).data;
 assert.equal(watching.watching,true);assert.equal(watching.away,false);assert.equal(watching.status.reason,'watching');
 await a.request('features/native/context',{input:{originalSnapshot:{...fixture.originalSnapshot,voice:{active:false,phase:'speaking'}}},headers});
 assert.equal((await a.request('features/awareness/status')).data.reason,'voice');
 await a.request('features/settings',{method:'PATCH',input:{awareness:false}});
 assert.equal((await a.request('features/awareness/snapshot')).data.active,null);assert.equal((await a.request('features/status')).data.nativeContext,null);
});

test('native lock signals preserve the Face Lock gate for Awareness and voice settings',async t=>{
 const headers=nativeSecret(t),a=await app(t),core=require('../backend/facelock-core.cjs'),lock=a.workspace.features.lock;
 const embedding=Array(128).fill(0);embedding[0]=1;
 lock.state={enabled:true,templates:[embedding,embedding,embedding],pin:core.hashPin('493827'),createdAt:Date.now(),updatedAt:Date.now(),...core.CLEAN_ATTEMPTS};
 await a.request('features/settings',{method:'PATCH',input:{awareness:true}});
 assert.equal((await a.request('features/native/context',{input:{event:'lock'},headers})).status,200);
 assert.equal((await a.request('features/lock/status')).data.locked,true);
 assert.equal((await a.request('features/awareness/status')).status,423);
 assert.equal((await a.request('features/awareness/snapshot')).status,423);
 assert.equal((await a.request('features/voice/original/ui',{input:{command:'voice-beta:get-config'}})).status,423);
 assert.equal((await a.request('features/native/context',{input:{event:'unlock'},headers})).status,423);
 assert.equal((await a.request('features/lock/pin',{input:{pin:'493827'}})).data.ok,true);
 assert.equal((await a.request('features/awareness/status')).status,200);
 lock.state=null;
});
