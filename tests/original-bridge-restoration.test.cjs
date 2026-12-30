const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../frontend/original-bridge.js'),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));

// Every request terminates in this fixture. No real key, server, mic or provider is used.
async function fixture({frame,nativeResult={cancelled:false}}={}){
 const requests=[],nativeCalls=[];
 let responder;
 const status={settings:{originalAgentConfig:{},awareness:false,cameraPreviewEnabled:false},profile:{},smart:{enabled:true,chatModel:'fixture-model',gemini:{configured:true}},wake:{running:false}};
 const scope={URL,location:{origin:'http://127.0.0.1',href:'http://127.0.0.1'},document:{querySelector:()=>({content:'fixture-token'}),documentElement:{style:{}}},navigator:{},localStorage:{setItem(){}},
  fetch:async(url,options={})=>{
   const request={url,method:options.method||'GET',body:options.body===undefined?undefined:JSON.parse(options.body)};
   requests.push(request);
   let reply=await responder?.(request);
   if(reply===undefined){
    if(url==='/api/features/status')reply={body:status};
    else if(url==='/api/computer/provider')reply={body:{configured:true,plannerModel:'fixture-planner',groundingModel:'fixture-grounding'}};
    else if(url==='/api/features/voice/original/ui')reply={body:{ok:true}};
    else if(url==='/api/features/smart/configure')reply={body:{ok:true}};
    else throw Error('Unexpected fixture request: '+url);
   }
   return new Response(JSON.stringify(reply.body),{status:reply.status||200,headers:{'Content-Type':'application/json'}});
  }
 };
 const desktop={call:async(action,input)=>{nativeCalls.push({action,input:plain(input)});return nativeResult;}};
 scope.window=scope;
 scope.parent=frame?{stonicOriginal:{workspaceFrame:()=>frame},stonicDesktop:desktop}:scope;
 if(!frame)scope.stonicDesktop=desktop;
 // AbortController is deliberately absent: the bridge's SSE loop stays disabled.
 vm.runInNewContext(source,scope,{filename:'original-bridge.js'});
 await scope.__originalBridge.ready;
 requests.length=0;
 return{bridge:scope.__originalBridge,requests,nativeCalls,respond(fn){responder=fn;}};
}

test('entered provider and trimmed key are checked, independently of configured status',async()=>{
 const f=await fixture();
 assert.deepEqual(plain(await f.bridge.validateKey('openrouter','  sk-or-fixture-entered-only  ')),{state:'ok',connected:true});
 assert.deepEqual(f.requests,[{url:'/api/features/voice/original/ui',method:'POST',body:{command:'voice-beta:check-provider',input:{provider:'openrouter',key:'sk-or-fixture-entered-only'}}}]);
 assert.equal(await f.bridge.invoke('get-openrouter-token'),'');
});

test('provider validation returns the original status shape for provider failures',async t=>{
 const cases=[
  ['openrouter_key_invalid','invalid_key'],['invalid_api_key','invalid_key'],['authentication_error','invalid_key'],['authentication_failed','invalid_key'],['401','invalid_key'],
  ['gemini_key_missing','no_key'],['openrouter_no_credit','no_credits'],['no_credits','no_credits'],['insufficient_quota','no_credits'],['key_limit','key_limit'],
  ['gemini_rate_limit','rate_limit'],['429','rate_limit'],['gemini_daily_quota','quota'],['resource_exhausted','quota'],['permission_denied','forbidden'],['403','forbidden'],
  ['model_not_found','model_unavailable'],['model_unavailable','model_unavailable'],['404','model_unavailable']
 ];
 for(const [code,kind]of cases)await t.test(code,async()=>{
  const f=await fixture();f.respond(()=>({body:{ok:false,code}}));
  assert.deepEqual(plain(await f.bridge.validateKey('gemini','fixture-entered-only')),{state:'issue',connected:false,issue:{provider:'gemini',kind}});
 });
});

test('unknown or transport failures do not invent an unsupported warning badge',async()=>{
 const f=await fixture();
 f.respond(()=>({body:{ok:false,code:'voice_runtime_unavailable',message:'fixture-entered-only should not appear'}}));
 const result=await f.bridge.validateKey('gemini','fixture-entered-only');
 assert.deepEqual(plain(result),{state:'unknown',connected:false});
 assert.equal(JSON.stringify(result).includes('fixture-entered-only'),false);
 f.respond(()=>({status:503,body:{code:'gemini_rate_limit',error:'fixture-entered-only should not appear'}}));
 assert.deepEqual(plain(await f.bridge.validateKey('gemini','fixture-entered-only')),{state:'issue',connected:false,issue:{provider:'gemini',kind:'rate_limit'}});
 f.respond(()=>{throw Error('Network unavailable');});
 assert.deepEqual(plain(await f.bridge.validateKey('gemini','fixture-entered-only')),{state:'unknown',connected:false});
 assert.equal(f.requests.some(request=>/configure|save|vault/.test(request.url)),false);
});

test('blank keys and unsupported providers are not probed',async()=>{
 const f=await fixture();
 assert.deepEqual(plain(await f.bridge.validateKey('gemini','  ')),{state:'missing',connected:false});
 assert.deepEqual(plain(await f.bridge.validateKey('openrouter',undefined)),{state:'missing',connected:false});
 assert.deepEqual(plain(await f.bridge.validateKey('unsupported','fixture')),{state:'unknown',connected:false});
 assert.deepEqual(f.requests,[]);
});

test('Gemini backup is saved through the encrypted original-voice settings route and can be explicitly cleared',async()=>{
 const f=await fixture();
 assert.equal(await f.bridge.invoke('save-gemini-token-backup','  fixture-backup-only  '),true);
 assert.equal(await f.bridge.invoke('get-gemini-token-backup'),'fixture-backup-only');
 assert.deepEqual(f.requests[0],{url:'/api/features/voice/original/ui',method:'POST',body:{command:'voice-beta:save-config',input:{keys:{geminiBackup:'fixture-backup-only'}}}});
 f.requests.length=0;
 assert.equal(await f.bridge.invoke('save-gemini-token-backup',''),true);
 assert.equal(await f.bridge.invoke('get-gemini-token-backup'),'');
 assert.deepEqual(f.requests[0].body,{command:'voice-beta:save-config',input:{keys:{geminiBackup:''}}});
});

test('failed backup save rejects and preserves the prior session draft',async()=>{
 const f=await fixture();
 await f.bridge.invoke('save-gemini-token-backup','fixture-previous');
 f.respond(request=>request.url==='/api/features/voice/original/ui'?{body:{ok:false,message:'Fixture save refused'}}:undefined);
 await assert.rejects(f.bridge.invoke('save-gemini-token-backup','fixture-replacement'),/Fixture save refused/);
 assert.equal(await f.bridge.invoke('get-gemini-token-backup'),'fixture-previous');
 f.respond(request=>request.url==='/api/features/voice/original/ui'?{status:500,body:{error:'Fixture vault unavailable'}}:undefined);
 await assert.rejects(f.bridge.invoke('save-gemini-token-backup',''),/Fixture vault unavailable/);
 assert.equal(await f.bridge.invoke('get-gemini-token-backup'),'fixture-previous');
});

test('primary provider saves use trimmed drafts; touched blank drafts explicitly remove keys',async()=>{
 const f=await fixture();
 await f.bridge.invoke('save-gemini-token','  fixture-primary  ');
 assert.deepEqual(f.requests[0].body,{enabled:true,apiKey:'fixture-primary',chatModel:'fixture-model'});
 assert.equal(await f.bridge.invoke('get-gemini-token'),'fixture-primary');
 f.requests.length=0;
 await f.bridge.invoke('save-gemini-token','');
 assert.deepEqual(f.requests[0],{url:'/api/features/smart/configure',method:'POST',body:{clearKey:true,enabled:true}});
 assert.equal(await f.bridge.invoke('get-gemini-token'),'');
 f.requests.length=0;
 await f.bridge.invoke('save-openrouter-token','  sk-or-fixture-only  ');
 assert.deepEqual(f.requests[0].body,{apiKey:'sk-or-fixture-only'});
 assert.equal(await f.bridge.invoke('get-openrouter-token'),'sk-or-fixture-only');
 f.requests.length=0;
 await f.bridge.invoke('save-openrouter-token','  ');
 assert.deepEqual(f.requests[0],{url:'/api/computer/provider',method:'POST',body:{clearKey:true}});
 assert.equal(await f.bridge.invoke('get-openrouter-token'),'');
});

test('failed primary and computer saves do not claim success or overwrite session drafts',async()=>{
 const f=await fixture();
 await f.bridge.invoke('save-gemini-token','fixture-previous');
 await f.bridge.invoke('save-openrouter-token','fixture-previous-router');
 f.respond(request=>request.method==='POST'?{status:500,body:{error:'Fixture save failed'}}:undefined);
 await assert.rejects(f.bridge.invoke('save-gemini-token','fixture-replacement'),/Fixture save failed/);
 await assert.rejects(f.bridge.invoke('save-openrouter-token',''),/Fixture save failed/);
 assert.equal(await f.bridge.invoke('get-gemini-token'),'fixture-previous');
 assert.equal(await f.bridge.invoke('get-openrouter-token'),'fixture-previous-router');
});

test('configured provider status never reveals persisted keys after reloading the original screen',async()=>{
 const f=await fixture();
 for(const command of ['get-gemini-token','get-gemini-token-backup','get-openrouter-token'])assert.equal(await f.bridge.invoke(command),'');
 assert.deepEqual(f.requests,[]);
 await f.bridge.invoke('save-gemini-token-backup','fixture-backup-only');
 const reloaded=await fixture();
 assert.equal(await reloaded.bridge.invoke('get-gemini-token-backup'),'');
 assert.deepEqual(reloaded.requests,[]);
});

test('legacy visual crop adds the outer frame offset and independently scales both axes',async()=>{
 const frame={clientWidth:1000,clientHeight:500,getBoundingClientRect:()=>({left:120,top:75,width:800,height:300})};
 const f=await fixture({frame});
 assert.deepEqual(plain(await f.bridge.invoke('visual-hub-capture',{x:50,y:25,width:600,height:300})),{success:true});
 assert.deepEqual(f.nativeCalls,[{action:'visual/export',input:{format:'png',title:'Stonic visual',bounds:{x:160,y:90,width:480,height:180}}}]);
 assert.deepEqual(f.requests,[]);
});

test('legacy crop has finite defaults without a frame or with unavailable frame dimensions',async()=>{
 const f=await fixture();
 await f.bridge.invoke('visual-hub-capture');
 assert.deepEqual(f.nativeCalls[0].input.bounds,{x:0,y:0,width:800,height:600});
 const frame={clientWidth:0,clientHeight:0,getBoundingClientRect:()=>({left:4,top:6,width:0,height:0})};
 const framed=await fixture({frame});
 await framed.bridge.invoke('visual-hub-capture',{x:NaN,y:Infinity,width:-10,height:0});
 assert.deepEqual(framed.nativeCalls[0].input.bounds,{x:4,y:6,width:1,height:1});
});

test('legacy capture cancellation and full-page capture contract remain intact',async()=>{
 const f=await fixture({nativeResult:{cancelled:true}});
 assert.deepEqual(plain(await f.bridge.invoke('visual-hub-capture',{x:1,y:2,width:3,height:4})),{success:false});
 const input={url:'http://127.0.0.1/fixture',title:'Fixture'};
 assert.deepEqual(plain(await f.bridge.invoke('visual-hub-capture-page',input)),{success:false});
 assert.deepEqual(f.nativeCalls[1],{action:'visual/capture-page',input});
});
