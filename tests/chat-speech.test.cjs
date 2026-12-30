const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {EventEmitter,once}=require('node:events'),{PassThrough}=require('node:stream'),{createRequire}=require('node:module');
const {createOriginalVoice}=require('../backend/original-voice.cjs');
const root=path.resolve(__dirname,'..'),privateKey='fixture-original-speech-private-key';
const wav=()=>{const value=Buffer.alloc(48);value.write('RIFF');value.writeUInt32LE(40,4);value.write('WAVEfmt ',8);value.writeUInt32LE(16,16);value.writeUInt16LE(1,20);value.writeUInt16LE(1,22);value.writeUInt32LE(24000,24);value.writeUInt32LE(48000,28);value.writeUInt16LE(2,32);value.writeUInt16LE(16,34);value.write('data',36);value.writeUInt32LE(4,40);return value;};
const audioReply=()=>new Response(wav(),{headers:{'content-type':'audio/wav'}});
const deferred=()=>{let resolve;const promise=new Promise(yes=>resolve=yes);return{promise,resolve};};

async function engineFixture(t){
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-chat-speech-')),calls=[],settings={characterId:'female_alice'};let implementation=async()=>audioReply(),spawned,brainCalls=0,locked=false;
  const engine=createOriginalVoice({root,dataDir,getSettings:()=>settings,getWorkspace:()=>({settings:{name:'Fixture',systemPrompt:'Fixture personality'}}),provider:()=>({authKind:'chatgpt',model:'fixture-chat-model',key:''}),complete:async()=>{brainCalls++;throw new Error('Speech must not query a model.');},isLocked:()=>locked,emit:()=>{},fetchImpl:async(url,options)=>{
    calls.push({url,options});if(url.endsWith('/beta/config'))return Response.json({ok:true,missing:[],config:{voice:{engine:JSON.parse(options.body).voice},keys:{gemini:true}}});
    if(!url.endsWith('/beta/speak'))return Response.json({ok:true});return implementation(url,options);
  },spawnImpl(executable,args,options){spawned={executable,args,options};const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>queueMicrotask(()=>child.emit('exit',0));queueMicrotask(()=>child.stdout.write(JSON.stringify({event:'ready',port:23457})+'\n'));return child;}});
  t.after(()=>engine.stop());
  return{engine,dataDir,calls,settings,setup:()=>engine.configure({geminiKey:privateKey,engine:'live',femaleVoice:'Aoede',maleVoice:'Charon'}),fetch:fn=>{implementation=fn;},locked:value=>{locked=value;},brainCalls:()=>brainCalls,spawned:()=>spawned};
}

test('typed speech sends the complete long answer to the configured original engine, with the current character voice and no model call',async t=>{
  const h=await engineFixture(t);await h.setup();const text='  '+('A complete answer with punctuation.\n'.repeat(700))+'THE END  ';
  assert.ok(text.length>24000&&text.length<32000);const reply=await h.engine.speak({text,gender:'male',geminiKey:'ignored-browser-key'});
  assert.deepEqual(reply,{audio:wav().toString('base64'),mime:'audio/wav'});const request=h.calls.at(-1);assert.match(request.url,/^http:\/\/127\.0\.0\.1:23457\/beta\/speak$/);
  assert.deepEqual(JSON.parse(request.options.body),{text,gender:'female'});assert.equal(request.options.method,'POST');assert.equal(request.options.redirect,'error');assert.equal(request.options.headers['x-stonic-voice-token'],h.spawned().options.env.STONIC_VOICE_TOKEN);assert.ok(request.options.signal instanceof AbortSignal);
  assert.equal(h.calls.filter(call=>call.url.endsWith('/beta/config')).length,1,'Read-aloud must reuse the configured speech profile');assert.equal(h.engine.status().profile.engine,'live');assert.equal(h.brainCalls(),0);
  h.settings.characterId='custom_male';h.settings.characterGender='male';await h.engine.speak({text:'A custom character keeps the selected original voice.'});assert.equal(JSON.parse(h.calls.at(-1).options.body).gender,'male');
  h.settings.characterId='male_jarvis';await h.engine.speak({text:'A changed character keeps its original voice.'});assert.equal(JSON.parse(h.calls.at(-1).options.body).gender,'male');
  for(const name of ['original-voice-profile.json','original-voice-settings.toml'])assert.ok(!(await fs.readFile(path.join(h.dataDir,name),'utf8')).includes(privateKey));assert.ok(!JSON.stringify(reply).includes(privateKey));
});

test('typed speech needs original setup and validates a bounded complete answer without truncation',async t=>{
  const h=await engineFixture(t);await assert.rejects(h.engine.speak({text:'Hello'}),{status:409,code:'original_voice_setup_required',setupRequired:true});assert.equal(h.calls.length,0);
  await h.setup();const count=h.calls.length;for(const text of ['',null,42,' \n\t'])await assert.rejects(h.engine.speak({text}),{status:400,code:'invalid_speech_text'});
  await assert.rejects(h.engine.speak(null),{status:400});await assert.rejects(h.engine.speak({text:'x'.repeat(131073)}),{status:413,code:'speech_text_too_large'});assert.equal(h.calls.length,count);
  const text='x'.repeat(131072);await h.engine.speak({text});assert.equal(JSON.parse(h.calls.at(-1).options.body).text,text);
  h.locked(true);await assert.rejects(h.engine.speak({text:'Locked answer'}),{status:423,code:'stonic_locked'});assert.equal(h.calls.length,count+1);
});

test('typed speech preserves a live voice delivery marker without exposing engine internals',async t=>{
  const h=await engineFixture(t);await h.setup();h.fetch(async()=>Response.json({deliveredLive:true,keys:{gemini:privateKey},token:h.spawned().options.env.STONIC_VOICE_TOKEN}));assert.deepEqual(await h.engine.speak({text:'Speak through the existing call.'}),{deliveredLive:true});
});

test('typed speech forwards useful provider errors while redacting speech credentials and the engine token',async t=>{
  const h=await engineFixture(t);await h.setup();const token=h.spawned().options.env.STONIC_VOICE_TOKEN;
  h.fetch(async()=>Response.json({ok:false,code:'voice_call_active',message:'Speech busy '+privateKey+' '+token+' Bearer another-secret'},{status:409}));
  await assert.rejects(h.engine.speak({text:'Fixture'}),error=>{assert.equal(error.status,409);assert.equal(error.code,'voice_call_active');assert.match(error.message,/Speech busy/);assert.ok(!error.message.includes(privateKey));assert.ok(!error.message.includes(token));assert.ok(!error.message.includes('another-secret'));return true;});
  h.fetch(async()=>{throw Object.assign(new Error('Transport '+privateKey+' '+token),{code:privateKey});});
  await assert.rejects(h.engine.speak({text:'Fixture'}),error=>{assert.equal(error.status,502);assert.equal(error.code,'original_speech_failed');assert.ok(!JSON.stringify({message:error.message,code:error.code}).includes(privateKey));assert.ok(!error.message.includes(token));return true;});
});

test('typed speech rejects invalid or oversized audio and bounds a streamed response before buffering it all',async t=>{
  const h=await engineFixture(t);await h.setup();for(const response of [new Response('not audio',{headers:{'content-type':'audio/wav'}}),new Response(wav(),{headers:{'content-type':'text/plain'}}),Response.json({audio:'not a delivery marker'})]){h.fetch(async()=>response);await assert.rejects(h.engine.speak({text:'Fixture'}),{status:502,code:'invalid_speech_audio'});}
  let cancelled=false;h.fetch(async()=>new Response(new ReadableStream({cancel(){cancelled=true;}}),{headers:{'content-type':'audio/wav','content-length':String(32*1024*1024+45)}}));await assert.rejects(h.engine.speak({text:'Fixture'}),{status:502,code:'speech_audio_too_large'});assert.equal(cancelled,true);
  let pulls=0;h.fetch(async()=>new Response(new ReadableStream({pull(controller){pulls++;controller.enqueue(new Uint8Array(8*1024*1024));},cancel(){cancelled=true;}}),{headers:{'content-type':'audio/wav'}}));await assert.rejects(h.engine.speak({text:'Fixture'}),{status:502,code:'speech_audio_too_large'});assert.ok(pulls<=6);assert.equal(cancelled,true);
});

for(const stop of ['disconnect','hangup','interrupt','stop'])test('typed speech cancels generation on '+stop,async t=>{
  const h=await engineFixture(t);await h.setup();const entered=deferred(),controller=new AbortController();let signal;
  h.fetch(async(url,options)=>{signal=options.signal;entered.resolve();return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true}));});
  const pending=h.engine.speak({text:'A speech request in progress.'},{signal:controller.signal}),rejected=assert.rejects(pending,{status:499,code:'original_speech_cancelled'});await entered.promise;
  if(stop==='disconnect')controller.abort();else await h.engine[stop]();await rejected;assert.equal(signal.aborted,true);
});

test('cancelling after speech headers discards the partial audio and closes its stream',async t=>{
  const h=await engineFixture(t);await h.setup();const entered=deferred(),controller=new AbortController();let cancelled=false;
  h.fetch(async()=>new Response(new ReadableStream({start(stream){stream.enqueue(wav());},async pull(stream){entered.resolve();if(!controller.signal.aborted)await new Promise(resolve=>controller.signal.addEventListener('abort',resolve,{once:true}));stream.enqueue(wav());},cancel(){cancelled=true;}}),{headers:{'content-type':'audio/wav'}}));
  const pending=h.engine.speak({text:'Do not play an incomplete speech response.'},{signal:controller.signal}),rejected=assert.rejects(pending,{status:499,code:'original_speech_cancelled'});await entered.promise;controller.abort();await rejected;
  assert.equal(controller.signal.aborted,true);assert.equal(cancelled,true);
});

test('the owner speak route aborts its request when the browser disconnects and removes event listeners',async t=>{
  const modulePath=path.join(root,'backend','feature-suite.cjs'),realRequire=createRequire(modulePath),module={exports:{}};let signal;const entered=deferred(),voice={status:()=>({configured:true}),stop(){},hangup:async()=>({ok:true}),speak:async(input,options)=>{assert.equal(input.text,'Complete fixture answer');signal=options.signal;entered.resolve();return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(new Error('Stopped'),{status:499})),{once:true}));}};
  const context={module,exports:module.exports,require:name=>name==='./original-voice.cjs'?{createOriginalVoice:()=>voice}:realRequire(name),process,Buffer,URL,AbortController,AbortSignal,FormData,fetch,setInterval,clearInterval};vm.runInNewContext(await fs.readFile(modulePath,'utf8'),context,{filename:modulePath});
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-speak-route-')),suite=module.exports.createFeatureSuite({root,dataDir,provider:()=>({}),upstream:async()=>{},getState:()=>({settings:{},memories:[],skills:[]}),saveWorkspace:async()=>{},body:async()=>({text:'Complete fixture answer'}),json:()=>assert.fail('Disconnected speech must not return audio')});t.after(()=>suite.close());
  const req=new EventEmitter(),res=new EventEmitter();req.method='POST';res.writableEnded=false;const pending=suite.handle(req,res,new URL('http://127.0.0.1/api/features/voice/original/speak')),rejected=assert.rejects(pending,{status:499});await entered.promise;res.destroyed=true;res.emit('close');await rejected;assert.equal(signal.aborted,true);assert.equal(req.listenerCount('aborted'),0);assert.equal(res.listenerCount('close'),0);
});

test('the typed speech HTTP route requires the owner token, respects Face Lock, and reports setup without a fallback',async t=>{
  const {createPreviewServer}=require('../preview.cjs'),dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-speak-owner-'));let remoteRequests=0;
  const instance=createPreviewServer({dataDir,fetchImpl:async()=>{remoteRequests++;throw new Error('Speech must not fall back to a billing API.');}});instance.server.listen(0,'127.0.0.1');await once(instance.server,'listening');t.after(async()=>{await instance.workspace.close();instance.server.closeAllConnections();await new Promise(resolve=>instance.server.close(resolve));});
  const url='http://127.0.0.1:'+instance.server.address().port+'/api/features/voice/original/speak',request=token=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(token?{'x-workspace-token':token}:{})},body:JSON.stringify({text:'Fixture answer'})});
  assert.equal((await request()).status,401);const setup=await request(instance.workspace.token);assert.equal(setup.status,409);assert.equal((await setup.json()).code,'original_voice_setup_required');
  const lock=instance.workspace.features.lock;lock.state={templates:[],createdAt:Date.now(),updatedAt:Date.now()};lock.lock('test');assert.equal((await request(instance.workspace.token)).status,423);lock.state=null;assert.equal(remoteRequests,0);
});
