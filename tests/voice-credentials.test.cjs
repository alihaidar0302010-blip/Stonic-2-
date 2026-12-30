const{test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const{EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const{createOriginalVoice}=require('../backend/original-voice.cjs');
const root=path.resolve(__dirname,'..');
async function fixture(t,{saved={},saveError=false,loadError=false}={}){
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-voice-credentials-')),calls=[],children=[],geminiKeys=[],writes=[];let vault={...saved};
 const options={root,dataDir,getSettings:()=>({characterId:'male_jarvis'}),getWorkspace:()=>({settings:{name:'Fixture',systemPrompt:'Fixture personality'}}),provider:()=>({authKind:'chatgpt',model:'fixture-model'}),complete:async()=>({content:'Fixture answer'}),emit:()=>{},getSavedKeys:()=>{if(loadError)throw Error('Do not expose fixture-vault-secret');return{...vault};},saveKeys:keys=>{if(saveError)throw Error('Do not expose fixture-vault-secret');writes.push({...keys});vault={...keys};},onGeminiKey:key=>geminiKeys.push(key),fetchImpl:async(url,options)=>{const input=JSON.parse(options.body||'{}');calls.push({url,input});if(url.endsWith('/beta/models'))return Response.json({ok:true,models:[],ears:true,voice:true});if(url.endsWith('/beta/speak'))return Response.json({deliveredLive:true});if(url.endsWith('/api/offer'))return Response.json({type:'answer',sdp:'fixture-answer'});return Response.json({ok:true,missing:[]});},spawnImpl(){const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>{};children.push(child);queueMicrotask(()=>child.stdout.write(JSON.stringify({event:'ready',port:23456})+'\n'));return child;}};
 const engine=createOriginalVoice(options);t.after(()=>engine.stop());t.after(()=>fs.rm(dataDir,{recursive:true,force:true}));
 return{engine,options,dataDir,calls,children,geminiKeys,writes,get saved(){return{...vault};}};
}
test('saved speech keys restore without opening the engine and lazily configure once for concurrent offers',async t=>{
 const secret='fixture-restored-speech-secret',f=await fixture(t,{saved:{gemini:secret,gemini_backup:'fixture-backup'}});
 assert.equal(f.engine.status().configured,true);assert.equal(f.engine.status().engineReady,false);assert.equal(f.engine.status().running,false);assert.equal(f.engine.settings().keys.gemini.set,true);assert.equal(f.engine.settings().ready,true);assert.equal(f.calls.length,0);assert.equal(f.children.length,0);assert.equal(f.writes.length,0);
 const offers=await Promise.all([f.engine.offer({sdp:'one'}),f.engine.offer({sdp:'two'})]);assert.ok(offers.every(value=>value.sdp==='fixture-answer'));assert.equal(f.children.length,1);assert.equal(f.calls.filter(c=>c.url.endsWith('/beta/config')).length,1);assert.equal(f.calls[0].input.keys.gemini,secret);assert.equal(f.engine.status().engineReady,true);assert.ok(!JSON.stringify([f.engine.status(),f.engine.settings()]).includes(secret));
 for(const file of await fs.readdir(f.dataDir))assert.ok(!(await fs.readFile(path.join(f.dataDir,file),'utf8')).includes(secret));
});
test('saved credentials can synthesize a typed reply without the user configuring again',async t=>{
 const f=await fixture(t,{saved:{gemini:'fixture-speech'}});assert.deepEqual(await f.engine.speak({text:'Fixture complete answer'}),{deliveredLive:true});assert.equal(f.children.length,1);assert.equal(f.calls.at(-1).input.text,'Fixture complete answer');assert.equal(f.writes.length,0);
});
test('key replacement is persisted and explicit removal clears speech and the shared Gemini callback',async t=>{
 const f=await fixture(t,{saved:{gemini:'fixture-old',groq:'fixture-other'}});
 await f.engine.saveSettings({keys:{gemini:'fixture-new'}});assert.deepEqual(f.saved,{gemini:'fixture-new',groq:'fixture-other'});assert.equal(f.writes.length,1);
 await f.engine.saveSettings({keys:{gemini:''}});assert.deepEqual(f.saved,{groq:'fixture-other'});assert.equal(f.geminiKeys.at(-1),'');assert.equal(f.engine.settings().keys.gemini.set,false);assert.equal(f.engine.status().configured,false);assert.throws(()=>f.engine.offer({}),{code:'original_voice_setup_required'});
 const restored=createOriginalVoice(f.options);t.after(()=>restored.stop());assert.equal(restored.settings().keys.gemini.set,false);assert.equal(restored.settings().keys.groq.set,true);
});
test('an engine crash preserves credentials and restarts on demand while application stop clears only RAM',async t=>{
 const f=await fixture(t,{saved:{gemini:'fixture-persisted'}});await f.engine.offer({sdp:'one'});f.children[0].emit('exit',1);assert.equal(f.engine.status().running,false);assert.equal(f.engine.status().configured,true);assert.equal(f.engine.settings().keys.gemini.set,true);await f.engine.offer({sdp:'two'});assert.equal(f.children.length,2);assert.equal(f.writes.length,0);
 f.engine.stop();assert.equal(f.engine.settings().keys.gemini.set,false);assert.deepEqual(f.saved,{gemini:'fixture-persisted'});const restored=createOriginalVoice(f.options);t.after(()=>restored.stop());assert.equal(restored.status().configured,true);assert.equal(restored.status().running,false);
});
test('secure storage failure cannot leak a key or start the engine and a read failure leaves voice unavailable',async t=>{
 const f=await fixture(t,{saved:{gemini:'fixture-old'},saveError:true});await assert.rejects(f.engine.saveSettings({keys:{gemini:'fixture-new'}}),error=>error.code==='voice_secure_storage_failed'&&!error.message.includes('fixture-vault-secret'));assert.deepEqual(f.saved,{gemini:'fixture-old'});assert.equal(f.children.length,0);assert.equal(f.calls.length,0);assert.equal(f.engine.settings().keys.gemini.set,true);
 const broken=await fixture(t,{loadError:true});assert.equal(broken.engine.status().configured,false);assert.equal(broken.engine.status().setupRequired,true);assert.ok(!JSON.stringify(broken.engine.status()).includes('fixture-vault-secret'));assert.equal(broken.children.length,0);
});
test('saved provider checks use the restored key without returning it to the sheet',async t=>{
 const secret='fixture-provider-restored',f=await fixture(t,{saved:{gemini:secret}});const result=await f.engine.checkProvider({provider:'gemini'});assert.equal(result.ok,true);assert.equal(f.calls.at(-1).input.key,secret);assert.ok(!JSON.stringify(result).includes(secret));assert.equal(f.writes.length,0);
});
test('applying timing with blank password fields keeps saved speech and brain credentials',async t=>{
 const f=await fixture(t,{saved:{gemini:'fixture-saved-speech',groq:'fixture-saved-brain'}});await f.engine.configure({brainProvider:'groq',brainModel:'fixture-groq',geminiKey:'',brainKey:'',responsePauseMs:'1000'});assert.equal(f.calls[0].input.keys.gemini,'fixture-saved-speech');assert.equal(f.calls[0].input.keys.groq,'fixture-saved-brain');assert.equal(f.engine.status().profile.responsePauseMs,'1000');assert.equal(f.writes.length,0);assert.deepEqual(f.saved,{gemini:'fixture-saved-speech',groq:'fixture-saved-brain'});
});
