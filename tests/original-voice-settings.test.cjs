const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const {createOriginalVoice}=require('../backend/original-voice.cjs');
const {adaptOriginalVoiceRenderer,originalVoiceFrontend,createOriginalVoiceUi}=require('../backend/original-voice-ui.cjs');
const root=path.resolve(__dirname,'..');
async function fixture(t,{smart=false,connected=true,response}={}){
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-voice-settings-')),calls=[];let starts=0;
 const options={root,dataDir,getSettings:()=>({smartEnabled:smart,characterId:'male_jarvis'}),getWorkspace:()=>({settings:{name:'Fixture Stonic',systemPrompt:'Fixture prompt'}}),provider:()=>{if(!connected)throw new Error('Connect Stonic AI.');return{authKind:'chatgpt',model:'fixture-chatgpt'};},complete:async()=>({content:'Fixture reply'}),emit:()=>{},fetchImpl:async(url,options)=>{calls.push({url,input:JSON.parse(options.body||'{}')});if(response)return response(url,options);if(url.endsWith('/beta/models'))return Response.json({ok:true,models:[{id:'fixture-model',label:'Fixture model',note:'Test'}],ears:true,voice:true});return Response.json({ok:true,missing:[],config:{}});},spawnImpl(){starts++;const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>{};queueMicrotask(()=>child.stdout.write(JSON.stringify({event:'ready',port:23456})+'\n'));return child;}};
 const engine=createOriginalVoice(options);t.after(()=>engine.stop());t.after(()=>fs.rm(dataDir,{recursive:true,force:true}));
 return{engine,dataDir,calls,options,get starts(){return starts;}};
}
test('original voice settings load without keys, provider connection, or a running engine',async t=>{
 const f=await fixture(t,{connected:false}),settings=f.engine.settings();
 assert.equal(settings.ok,true);assert.equal(settings.mode,'custom');assert.equal(settings.voice,'tts');assert.equal(settings.ready,false);assert.equal(settings.provider,'stonic');assert.deepEqual(settings.missing,['gemini_key','stonic_connection']);assert.equal(settings.cloud.active,false);assert.equal(settings.stayQuietAvailable,false);assert.equal(f.starts,0);assert.equal(f.calls.length,0);
});
test('incomplete voice selections save, retain all model choices, and restore without retaining keys',async t=>{
 const f=await fixture(t),models={...f.engine.settings().models,gemini:'gemini-fixture-model',groq:'groq-fixture-model'};
 const saved=await f.engine.saveSettings({mode:'custom',voice:'live',provider:'gemini',thinking:'high',models,keys:{},responsePauseMs:'1100',bargeInMode:'manual',femaleVoice:'Kore',maleVoice:'Fenrir'});
 assert.equal(saved.voice,'live');assert.equal(saved.provider,'gemini');assert.equal(saved.thinking,'high');assert.equal(saved.models.groq,'groq-fixture-model');assert.equal(saved.ready,false);assert.equal(f.starts,0);
 const restored=createOriginalVoice(f.options);t.after(()=>restored.stop());const next=restored.settings();assert.equal(next.voice,'live');assert.equal(next.provider,'gemini');assert.equal(next.thinking,'high');assert.equal(next.models.groq,'groq-fixture-model');assert.equal(next.tuning.responsePauseMs,'1100');assert.equal(next.tuning.bargeInMode,'manual');assert.equal(next.tuning.femaleVoice,'Kore');assert.equal(next.tuning.maleVoice,'Fenrir');assert.equal(next.keys.gemini.set,false);
});
test('Standard and Expressive selections reach the engine with selected thinking and memory-only keys',async t=>{
 const f=await fixture(t),secret='fixture-voice-private-key';
 const saved=await f.engine.saveSettings({mode:'custom',voice:'live',provider:'gemini',thinking:'medium',models:{...f.engine.settings().models,gemini:'gemini-fixture'},keys:{gemini:secret,geminiBackup:'fixture-backup-private-key'}});
 assert.equal(saved.ready,true);assert.equal(saved.keys.gemini.set,true);for(const value of Object.values(saved.keys))assert.equal(typeof value.hint,'string','Original aK component requires a string hint for saved connections.');const payload=f.calls.at(-1).input;assert.equal(payload.voice,'live');assert.equal(payload.brain.provider,'gemini');assert.equal(payload.brain.model,'gemini-fixture');assert.equal(payload.brain.thinking,'medium');assert.equal(payload.keys.gemini,secret);assert.equal(payload.keys.gemini_backup,'fixture-backup-private-key');assert.equal(payload.stay_quiet,false);assert.equal(payload.screen.aim,'off');assert.deepEqual(payload.agent.tools,[]);
 await f.engine.saveSettings({voice:'tts',provider:'stonic',thinking:'high'});assert.equal(f.calls.at(-1).input.voice,'tts');assert.equal(f.calls.at(-1).input.brain.model,'fixture-chatgpt');assert.equal(f.calls.at(-1).input.brain.thinking,'high');assert.equal(f.starts,1);
 for(const name of await fs.readdir(f.dataDir)){const file=await fs.readFile(path.join(f.dataDir,name),'utf8');assert.ok(!file.includes(secret));assert.ok(!file.includes('fixture-backup-private-key'));}
 assert.ok(!JSON.stringify(f.engine.settings()).includes(secret));assert.ok(!JSON.stringify(f.engine.status()).includes(secret));
});
test('Smart voice preserves the independent Gemini and ChatGPT brain router',async t=>{
 const f=await fixture(t,{smart:true});assert.deepEqual(f.engine.settings().availableProviders,['stonic']);
 await f.engine.saveSettings({provider:'anthropic',models:{anthropic:'fixture-claude'},keys:{gemini:'fixture-key'}});
 assert.equal(f.engine.settings().provider,'stonic');assert.equal(f.calls.at(-1).input.brain.provider,'stonic');assert.equal(f.calls.at(-1).input.brain.model,'fixture-chatgpt');
});
test('removing the speech key disables voice and is persisted without starting the microphone or provider',async t=>{
 const f=await fixture(t);await f.engine.saveSettings({keys:{gemini:'fixture-key'}});const count=f.calls.length;
 const saved=await f.engine.saveSettings({keys:{gemini:''}});assert.equal(saved.keys.gemini.set,false);assert.equal(saved.ready,false);assert.equal(f.engine.status().configured,false);assert.equal(f.engine.status().running,false);assert.equal(f.calls.length,count);assert.throws(()=>f.engine.offer({}),{code:'original_voice_setup_required'});
});
test('invalid settings and unavailable vendor features never mutate persisted selections',async t=>{
 const f=await fixture(t);await f.engine.saveSettings({thinking:'medium'});const before=await fs.readFile(path.join(f.dataDir,'original-voice-profile.json'),'utf8');
 for(const input of [{mode:'cloud'},{thinking:'xhigh'},{voice:'cloud'},{stayQuiet:true},{provider:'invented'},{models:{gemini:'bad\nmodel'}},{responsePauseMs:'NaN'},{keys:{gemini:'bad\nkey'}},{keys:{cloud:'key'}}])await assert.rejects(f.engine.saveSettings(input));
 assert.equal(await fs.readFile(path.join(f.dataDir,'original-voice-profile.json'),'utf8'),before);assert.equal(f.starts,0);
});
test('provider checks use the original runtime list operation without retaining submitted keys',async t=>{
 const secret='fixture-check-private-key',f=await fixture(t,{response:async()=>Response.json({ok:false,code:'gemini_key_invalid',message:'Invalid '+secret})});
 assert.deepEqual(await f.engine.checkProvider({provider:'gemini'}),{ok:false,code:'gemini_key_missing'});assert.equal(f.starts,0);
 const result=await f.engine.checkProvider({provider:'gemini',key:secret});assert.equal(f.calls[0].url,'http://127.0.0.1:23456/beta/models');assert.equal(result.code,'gemini_key_invalid');assert.ok(!JSON.stringify(result).includes(secret));assert.equal(f.engine.settings().keys.gemini.set,false);assert.deepEqual(await fs.readdir(f.dataDir),[]);
});
test('provider model lists filter malformed IDs and do not expose response credentials',async t=>{
 const secret='fixture-check-secret',f=await fixture(t,{response:async()=>Response.json({ok:true,models:[{id:'good-model',label:'Label '+secret,note:secret},{id:'bad\nmodel'},{id:'bad model'},{id:secret}],ears:true,voice:false,keys:{gemini:secret}})});
 const result=await f.engine.checkProvider({provider:'gemini',key:secret});assert.equal(result.models.length,1);assert.equal(result.models[0].id,'good-model');assert.equal(result.ears,true);assert.equal(result.voice,false);assert.ok(!JSON.stringify(result).includes(secret));
});
test('provider check error codes cannot return an echoed key',async t=>{
 const secret='fixture_secret_key',f=await fixture(t,{response:async()=>Response.json({ok:false,code:secret,message:'Invalid '+secret})});
 const result=await f.engine.checkProvider({provider:'gemini',key:secret});assert.equal(result.code,'provider_failed');assert.ok(!JSON.stringify(result).includes(secret));
});
test('original UI adapter preserves original sheet and source bytes, with functional capability restrictions',async()=>{
 const file=path.join(root,'reference/original/dist/assets/index-CerpdyQV.js'),source=await fs.readFile(file,'utf8'),hash=crypto.createHash('sha256').update(source).digest('hex'),adapted=adaptOriginalVoiceRenderer(source);
 assert.equal(hash,'e6047c7da76377260fa40b677cd3247b1743c542a994c8623edc89336a4c2b32');assert.ok(adapted.includes('const X_e=({beta:x,onClose:t})=>'));assert.ok(adapted.includes('eK=["stonic",'));assert.ok(adapted.includes('disabled:D==="cloud"'));assert.ok(adapted.includes('disabled:d,"aria-disabled":d'));assert.ok(adapted.includes('Requires the original Claude desktop agent.'));
 assert.equal(await fs.readFile(file,'utf8'),source);const frontend=originalVoiceFrontend(root);assert.ok(frontend.includes('l.jsx(X_e,'));assert.ok(frontend.includes("w_e.stonic='Your AI'"));assert.ok(frontend.includes(':has(>button:nth-child(5))'));assert.ok(adapted.includes('eK[D(414)](D=>G.includes(D))')||/eK\[[^\]]+\]\(D=>G.includes\(D\)\)/.test(adapted),'Provider options must retain the original availableProviders filtering.');assert.ok(!frontend.includes('localStorage'));
});
test('voice IPC adapter returns the original sheet contract and rejects unsupported operations',async t=>{
 const f=await fixture(t),ui=createOriginalVoiceUi({voice:f.engine});assert.equal((await ui.invoke('voice-beta:get-config')).ok,true);assert.equal((await ui.invoke('voice-beta:save-config',{thinking:'medium'})).thinking,'medium');assert.equal((await ui.invoke('voice-beta:save-config',{mode:'cloud'})).code,'cloud_unavailable');assert.equal((await ui.invoke('voice-beta:start')).ok,false);
});
