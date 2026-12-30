const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{once,EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const {createPreviewServer}=require('../preview.cjs');
const {createOriginalVoice}=require('../backend/original-voice.cjs');

async function fixture(t){
 const dataDir=await fsp.mkdtemp(path.join(os.tmpdir(),'stonic-credential-restart-')),key=crypto.randomBytes(32),instances=[];
 const store={encryptionAvailable:()=>true,readObject(file){const bytes=fs.readFileSync(file),decipher=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));decipher.setAuthTag(bytes.subarray(12,28));return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8'));},writeObject(file,value){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv),encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,Buffer.concat([iv,cipher.getAuthTag(),encrypted]));}};
 async function open({providerSecretsStore=store}={}){
  const calls=[];let starts=0,closed=false;
  const fetchImpl=async(url,options={})=>{const address=String(url);calls.push({url:address,options});if(address.startsWith('http://127.0.0.1:23456'))return Response.json(address.endsWith('/api/offer')?{sdp:'fixture-answer',type:'answer'}:{ok:true,missing:[],config:{}});if(address.includes('generativelanguage.googleapis.com/v1beta/models'))return Response.json({models:[{name:'models/gemini-fixture',supportedGenerationMethods:['generateContent']}]});if(address.endsWith('/chat/completions'))return Response.json({choices:[{message:{role:'assistant',content:'Fixture answer.'}}]});if(address.includes('api.elevenlabs.io/v1/text-to-speech/'))return new Response(Buffer.from([0x49,0x44,0x33,1,2,3]),{status:200,headers:{'content-type':'audio/mpeg'}});throw Error('Unexpected fixture endpoint.');};
  const instance=createPreviewServer({dataDir,providerSecretsStore,fetchImpl,voiceFactory:options=>createOriginalVoice({...options,spawnImpl(){starts++;const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>{};queueMicrotask(()=>child.stdout.write(JSON.stringify({event:'ready',port:23456})+'\n'));return child;}})});
  instance.server.listen(0,'127.0.0.1');await once(instance.server,'listening');const url='http://127.0.0.1:'+instance.server.address().port;
  const request=async(route,input,method=input===undefined?'GET':'POST')=>{const response=await fetch(url+'/api/'+route,{method,headers:{'Content-Type':'application/json','x-workspace-token':instance.workspace.token},...(input===undefined?{}:{body:JSON.stringify(input)})});return{status:response.status,data:await response.json()};};
  async function close(){if(closed)return;closed=true;await instance.workspace.close();instance.server.closeAllConnections();await new Promise(resolve=>instance.server.close(resolve));await instance.workspace.flush();}
  const result={request,close,calls,get starts(){return starts;}};instances.push(result);return result;
 }
 t.after(async()=>{for(const instance of instances)await instance.close();const target=path.resolve(dataDir),temporaryRoot=path.resolve(os.tmpdir())+path.sep;assert.ok(target.startsWith(temporaryRoot)&&path.basename(target).startsWith('stonic-credential-restart-'));await fsp.rm(target,{recursive:true,force:true});});
 return{dataDir,store,open};
}
const voiceCall=(a,input)=>a.request('features/voice/original/ui',{command:'voice-beta:save-config',input});
const voiceConfig=a=>a.request('features/voice/original/ui',{command:'voice-beta:get-config'});
const chatKey='fixture-chat-private',geminiKey='fixture-gemini-private',elevenLabsKey='fixture-elevenlabs-private',computerKey='fixture-computer-private',groqKey='fixture-groq-private',backupKey='fixture-backup-private';

test('ElevenLabs has an independent secure key, speech toggle and restart-safe voice settings',async t=>{
 const f=await fixture(t),first=await f.open();
 const saved=await first.request('features/voice/elevenlabs/configure',{apiKey:elevenLabsKey,enabled:true,voiceId:'fixtureVoice_123',model:'eleven_flash_v2_5'});
 assert.equal(saved.status,200);assert.equal(saved.data.configured,true);assert.equal(saved.data.enabled,true);assert.equal(saved.data.voiceId,'fixtureVoice_123');
 const publicState=(await first.request('state')).data;assert.equal(publicState.settings.elevenLabsEnabled,true);assert.equal(publicState.settings.elevenLabsConfigured,true);
 const speech=await first.request('features/voice/elevenlabs/speak',{text:'A short spoken answer.'});assert.equal(speech.status,200);assert.equal(speech.data.mime,'audio/mpeg');assert.deepEqual(Buffer.from(speech.data.audio,'base64'),Buffer.from([0x49,0x44,0x33,1,2,3]));
 const request=first.calls.find(call=>call.url.includes('api.elevenlabs.io'));assert.equal(request.options.headers['xi-api-key'],elevenLabsKey);assert.equal(JSON.parse(request.options.body).model_id,'eleven_flash_v2_5');
 for(const route of ['state','features/status','export'])assert.ok(!JSON.stringify((await first.request(route)).data).includes(elevenLabsKey),route+' exposed the ElevenLabs key.');
 assert.ok(!fs.readFileSync(path.join(f.dataDir,'features.json'),'utf8').includes(elevenLabsKey));assert.ok(!fs.readFileSync(path.join(f.dataDir,'provider-secrets.enc')).includes(Buffer.from(elevenLabsKey)));
 await first.close();const next=await f.open();const status=(await next.request('features/status')).data;
 assert.equal(status.elevenLabs.configured,true);assert.equal(status.elevenLabs.enabled,true);assert.equal(status.elevenLabs.voiceId,'fixtureVoice_123');assert.equal((await next.request('state')).data.settings.elevenLabsEnabled,true);
 await next.request('features/voice/elevenlabs/configure',{enabled:false,voiceId:'fixtureVoice_123',model:'eleven_flash_v2_5'});assert.equal((await next.request('features/voice/elevenlabs/speak',{text:'Must remain off'})).status,409);
 await next.close();
});

test('compatible continuous voice uses Gemini as the Smart Stonic answer engine',async t=>{
 const f=await fixture(t),app=await f.open();
 assert.equal((await app.request('settings',{apiKey:chatKey,model:'fixture-chat-model'})).status,200);
 const smart=await app.request('features/smart/configure',{apiKey:geminiKey,chatModel:'gemini-fixture',enabled:true});assert.equal(smart.status,200);
 const response=await app.request('features/voice/turn',{text:'Synthetic voice test'});assert.equal(response.status,200);assert.equal(response.data.text,'Fixture answer.');
 const request=app.calls.find(call=>call.url.endsWith('/chat/completions'));assert.ok(request);assert.equal(JSON.parse(request.options.body).model,'gemini-fixture');assert.equal(request.options.headers.Authorization,'Bearer '+geminiKey);
 await app.close();
});

test('full app restart restores chat, computer, Gemini and voice keys without starting a microphone or voice engine',async t=>{
 const f=await fixture(t),first=await f.open();
 assert.equal((await first.request('settings',{apiKey:chatKey,model:'fixture-chat'})).status,200);
 assert.equal((await first.request('computer/provider',{apiKey:computerKey,plannerModel:'fixture-planner',groundingModel:'fixture-grounder'})).status,200);
 const saved=await voiceCall(first,{provider:'stonic',voice:'tts',keys:{gemini:geminiKey,geminiBackup:backupKey,groq:groqKey}});assert.equal(saved.data.ok,true);assert.equal(saved.data.ready,true);assert.equal(first.starts,1);
 await first.close();const next=await f.open();
 const state=(await next.request('state')).data,status=(await next.request('features/status')).data,voice=(await voiceConfig(next)).data;
 assert.equal(state.settings.hasKey,true);assert.equal(state.settings.configured,true);assert.equal((await next.request('computer/provider')).data.configured,true);assert.equal(status.smart.gemini.configured,true);assert.equal(status.originalVoice.configured,true);assert.equal(voice.ready,true);assert.equal(voice.keys.gemini.set,true);assert.equal(voice.keys.geminiBackup.set,true);assert.equal(voice.keys.groq.set,true);assert.equal(next.starts,0);assert.equal(next.calls.length,0);
 assert.equal((await next.request('settings',{apiKey:'',name:'Fixture restored'})).data.settings.hasKey,true);assert.equal((await next.request('computer/provider',{apiKey:''})).data.configured,true);
 const spoken=await next.request('features/voice/original/offer',{sdp:'fixture-offer',type:'offer'});assert.equal(spoken.status,200);assert.equal(spoken.data.sdp,'fixture-answer');assert.equal(next.starts,1);const configured=next.calls.find(call=>call.url.endsWith('/beta/config'));assert.ok(configured);assert.equal(JSON.parse(configured.options.body).keys.gemini,geminiKey);assert.equal(JSON.parse(configured.options.body).keys.groq,groqKey);
 assert.equal((await next.request('features/voice/original/configure',{responsePauseMs:'1000'})).status,200,'Voice settings can be changed without resubmitting any key.');
 const models=await next.request('features/smart/models');assert.equal(models.status,200);assert.equal(next.calls.find(call=>call.url.includes('/v1beta/models')).options.headers['x-goog-api-key'],geminiKey);
 for(const route of ['state','export','features/export']){const exported=JSON.stringify((await next.request(route)).data);for(const secret of [chatKey,geminiKey,computerKey,groqKey,backupKey])assert.ok(!exported.includes(secret),route+' exposed a key.');}
 for(const file of ['workspace.json','workspace.backup.json','features.json','original-voice-profile.json','original-voice-settings.toml']){if(!fs.existsSync(path.join(f.dataDir,file)))continue;const text=fs.readFileSync(path.join(f.dataDir,file),'utf8');for(const secret of [chatKey,geminiKey,computerKey,groqKey,backupKey])assert.ok(!text.includes(secret),file+' contains a plaintext key.');}
 const encrypted=fs.readFileSync(path.join(f.dataDir,'provider-secrets.enc'));for(const secret of [chatKey,geminiKey,computerKey,groqKey,backupKey])assert.equal(encrypted.includes(Buffer.from(secret)),false);
});

test('explicit key removal survives another full restart and blank fields retain saved connections',async t=>{
 const f=await fixture(t),first=await f.open();await first.request('settings',{apiKey:chatKey,model:'fixture-chat'});await first.request('computer/provider',{apiKey:computerKey});assert.equal((await voiceCall(first,{provider:'stonic',keys:{gemini:geminiKey,groq:groqKey}})).data.ok,true);await first.close();
 const next=await f.open();assert.equal((await next.request('settings',{apiKey:'  '})).data.settings.hasKey,true);assert.equal((await next.request('computer/provider',{apiKey:'  '})).data.configured,true);assert.equal((await next.request('features/smart/configure',{apiKey:'',enabled:false})).data.gemini.configured,true);
 assert.equal((await next.request('settings',{clearKey:true})).data.settings.hasKey,false);assert.equal((await next.request('computer/provider',{clearKey:true})).data.configured,false);assert.equal((await next.request('features/smart/configure',{clearKey:true})).data.gemini.configured,false);assert.equal((await voiceCall(next,{keys:{groq:''}})).data.ok,true);await next.close();
 const last=await f.open();assert.equal((await last.request('state')).data.settings.hasKey,false);assert.equal((await last.request('computer/provider')).data.configured,false);assert.equal((await last.request('features/smart/status')).data.gemini.configured,false);const voice=(await voiceConfig(last)).data;assert.equal(voice.keys.gemini.set,false);assert.equal(voice.keys.groq.set,false);assert.equal(voice.ready,false);assert.equal(last.starts,0);assert.equal(last.calls.length,0);
});

test('changing the compatible provider address never sends its old saved key to the new endpoint',async t=>{
 const f=await fixture(t),first=await f.open();await first.request('settings',{apiKey:chatKey,model:'fixture-chat'});await first.close();const next=await f.open();const changed=await next.request('settings',{baseUrl:'https://new-fixture.example/v1',apiKey:''});assert.equal(changed.status,200);assert.equal(changed.data.settings.hasKey,false);assert.equal((await next.request('chat',{message:'Fixture should not be sent'})).status,409);assert.equal(next.calls.length,0);await next.close();const last=await f.open();assert.equal((await last.request('state')).data.settings.hasKey,false);assert.equal((await last.request('models')).status,409);assert.equal(last.calls.length,0);
});

test('secure storage failures do not report a saved key or replace unreadable ciphertext',async t=>{
 const f=await fixture(t),file=path.join(f.dataDir,'provider-secrets.enc');fs.writeFileSync(file,'preserve-this-unreadable-ciphertext');const broken={encryptionAvailable:()=>true,readObject(){throw Error('fixture-unlock-secret');},writeObject(){throw Error('Should never overwrite ciphertext.');}},app=await f.open({providerSecretsStore:broken});
 const state=(await app.request('state')).data;assert.equal(state.settings.credentialStorage.readable,false);assert.equal(state.settings.credentialStorage.error.code,'credential_storage_read_failed');assert.equal(state.settings.hasKey,false);
 assert.equal((await app.request('settings',{apiKey:chatKey,model:'fixture-chat'})).status,503);assert.equal((await app.request('computer/provider',{apiKey:computerKey})).status,503);assert.equal((await app.request('features/smart/configure',{apiKey:geminiKey,enabled:false})).status,503);const voice=await voiceCall(app,{provider:'groq',keys:{gemini:geminiKey}});assert.equal(voice.data.ok,false);assert.equal(voice.data.code,'voice_secure_storage_failed');assert.equal((await voiceConfig(app)).data.keys.gemini.set,false);assert.equal((await app.request('features/smart/status')).data.gemini.configured,false);assert.equal(app.starts,0);assert.equal(app.calls.length,0);assert.equal(fs.readFileSync(file,'utf8'),'preserve-this-unreadable-ciphertext');
});
