const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {once}=require('node:events');
const {createChatGPT,SCOPES,ISSUER,RESOURCE}=require('../backend/providers/chatgpt.cjs');
const {responseRequest,consumeResponse}=require('../backend/providers/responses-wire.cjs');
const {fixture,store,sse}=require('./helpers/chatgpt-fixture.cjs');
async function setup(t,options={}){const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-chatgpt-test-')),remote=fixture(),provider=createChatGPT({dataDir,store,fetchImpl:remote.fetchImpl,...options});t.after(()=>provider.close());return{provider,remote,dataDir};}

test('independent registration validates PKCE/state/identity and keeps tokens out of public status',async t=>{
  const {provider,remote}=await setup(t);const start=await provider.startLogin(),authorize=new URL(start.url);
  assert.equal(authorize.origin,ISSUER);assert.equal(authorize.searchParams.get('client_id'),'dynamic_agent_client');assert.equal(authorize.searchParams.get('agent_name_hint'),'Stonic 2');assert.equal(authorize.searchParams.get('resource'),RESOURCE);assert.equal(authorize.searchParams.get('scope'),SCOPES);
  const wrong=new URL(authorize.searchParams.get('redirect_uri'));wrong.searchParams.set('state','wrong');wrong.searchParams.set('code','wrong');assert.equal((await fetch(wrong)).status,400);assert.equal(provider.status().pending.status,'waiting');
  const done=await remote.finish(start);assert.equal(done.status,200);const active=provider.status().active;assert.equal(active.planEnabled,true);assert.match(active.clientId,/^oaiapp_/);assert.equal(active.model,'');
  const safe=JSON.stringify(provider.status());for(const token of remote.tokens)assert.ok(!safe.includes(token));assert.ok(!safe.includes('id_token'));
  await provider.chooseModel('fixture-chatgpt');assert.equal(provider.status().active.model,'fixture-chatgpt');assert.equal((await provider.models()).models.length,1);assert.equal((await provider.models()).verifiedAccess,false);
});

test('invalid nonce/audience/expired identity/mismatched registration never installs credentials',async t=>{
  for(const invalid of [{nonce:'wrong'},{audience:'wrong'},{expiration:1}]){const{provider,remote}=await setup(t);assert.equal((await remote.finish(await provider.startLogin(),invalid)).status,400);assert.equal(provider.status().accounts.length,0);}
  const {provider,remote}=await setup(t);await remote.finish(await provider.startLogin());const account=provider.status().active;const initial=await provider.access();const retry=await provider.startLogin({accountId:account.id});assert.equal((await remote.finish(retry,{callbackClientId:'oaiapp_someone_else'})).status,400);assert.equal((await provider.access()).accessToken,initial.accessToken);
});

test('saved registrations and host identity survive sign-out; separate accounts do not overwrite each other',async t=>{
  const {provider,remote}=await setup(t);const first=await provider.startLogin();await remote.finish(first);const one=provider.status().active;
  const second=await provider.startLogin();await remote.finish(second,{subject:'second-subject'});const two=provider.status().active;assert.notEqual(one.id,two.id);assert.equal(provider.status().accounts.length,2);
  await provider.selectAccount(one.id);const logout=await provider.signOut(one.id);assert.equal(logout.revocationConfirmed,true);assert.equal(provider.status().active.signedIn,false);assert.equal(provider.status().accounts.find(a=>a.id===two.id).signedIn,true);
  const retry=await provider.startLogin({accountId:one.id}),url=new URL(retry.url);assert.equal(url.searchParams.get('client_id'),one.clientId);assert.equal(url.searchParams.get('ext_agent_host_id'),new URL(first.url).searchParams.get('ext_agent_host_id'));assert.ok(!url.searchParams.has('agent_name_hint'));assert.ok(!url.searchParams.has('id_token_hint'));
  assert.equal((await remote.finish(retry,{omitClientId:true})).status,200);assert.equal(provider.status().accounts.length,2);
});

test('scope checks, cross-instance refresh serialization, token rotation and latest-token revocation',async t=>{
  const {provider,remote,dataDir}=await setup(t);await remote.finish(await provider.startLogin(),{seconds:1});const other=createChatGPT({dataDir,store,fetchImpl:remote.fetchImpl});t.after(()=>other.close());
  const results=await Promise.all([provider.access(),other.access(),provider.access()]);assert.equal(remote.refreshes,1);assert.equal(new Set(results.map(r=>r.accessToken)).size,1);
  const refresh=remote.requests.find(r=>r.options.body instanceof URLSearchParams&&r.options.body.get('grant_type')==='refresh_token');assert.ok(!refresh.options.body.has('scope'));
  await provider.signOut(provider.status().activeId);const revocation=remote.requests.find(r=>r.url.endsWith('/fixture/revoke'));assert.equal(revocation.options.body.get('token'),'fixture-rotated-refresh-1');assert.equal(other.status().active.signedIn,false);
  const denied=await setup(t);await denied.remote.finish(await denied.provider.startLogin(),{scope:'openid profile email'});await assert.rejects(denied.provider.models(),{code:'chatgpt_plan_disabled'});
  const removed=await setup(t);await removed.remote.finish(await removed.provider.startLogin(),{seconds:1});removed.remote.refreshScope='openid';await assert.rejects(removed.provider.models(),{code:'chatgpt_plan_disabled'});assert.equal(removed.provider.status().active.planEnabled,false);
});

test('cancelled or declined sign-in cannot replace an existing session',async t=>{
  const {provider,remote}=await setup(t);await remote.finish(await provider.startLogin());const active=provider.status().activeId;const start=await provider.startLogin();const authorize=new URL(start.url),callback=new URL(authorize.searchParams.get('redirect_uri'));callback.searchParams.set('state',authorize.searchParams.get('state'));callback.searchParams.set('error','access_denied');assert.equal((await fetch(callback)).status,400);assert.equal(provider.status().activeId,active);assert.equal(provider.status().pending.status,'error');
  await provider.startLogin();provider.cancelLogin();assert.equal(provider.status().pending,null);
});

test('Responses conversion preserves encrypted reasoning and namespace tools while omitting unsupported fields',async()=>{
  const raw=[{type:'reasoning',id:'rs',encrypted_content:'cipher',summary:[]},{type:'function_call',call_id:'call',name:'notes',arguments:'{}',namespace:'stonic'}];
  const request=responseRequest({model:'test',reasoning_effort:'low',max_tokens:99,temperature:0,messages:[{role:'system',content:'Instructions'},{role:'user',content:[{type:'text',text:'hello'},{type:'image_url',image_url:{url:'data:image/png;base64,aA=='}}]},{role:'assistant',_responsesOutput:raw},{role:'tool',tool_call_id:'call',content:'ok'}],tools:[{type:'function',function:{name:'notes',parameters:{type:'object',properties:{}}}}]});
  assert.equal(request.reasoning.effort,'low');assert.equal(request.instructions,'Instructions');assert.equal(request.store,false);assert.equal(request.stream,true);assert.equal(request.tools[0].type,'namespace');assert.equal(request.tools[0].tools[0].name,'notes');assert.ok(!('max_tokens'in request));assert.ok(!('temperature'in request));assert.ok(request.input.some(i=>i.encrypted_content==='cipher'));assert.equal(request.input.at(-1).type,'function_call_output');
  const result=await consumeResponse(sse(raw));assert.equal(result.choices[0].message.tool_calls[0].namespace,'stonic');assert.equal(result.choices[0].message._responsesOutput[0].encrypted_content,'cipher');
});

test('stream success requires response.completed, including split CRLF and failures after text',async()=>{
  for(const type of ['response.failed','response.incomplete','error'])await assert.rejects(consumeResponse(new Response('data: '+JSON.stringify({type:'response.output_text.delta',delta:'partial'})+'\n\ndata: '+JSON.stringify({type,error:{message:'quota'}})+'\n\n')),/did not complete/);
  await assert.rejects(consumeResponse(new Response('data: {"type":"response.output_text.delta","delta":"partial"}\n\n')),{code:'chatgpt_stream_interrupted'});
  const completed='data: '+JSON.stringify({type:'response.completed',response:{status:'completed',output:[{type:'message',content:[{type:'output_text',text:'split works'}]}]}})+'\r\n\r\n';
  const stream=new ReadableStream({start(controller){for(const character of completed)controller.enqueue(new TextEncoder().encode(character));controller.close();}});assert.equal((await consumeResponse(new Response(stream))).choices[0].message.content,'split works');
});

test('workspace chat, proposals, agents and visuals use ChatGPT without an API key or billing fallback',async t=>{
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-chatgpt-workspace-')),remote=fixture();const app=require('../preview.cjs').createPreviewServer({dataDir,fetchImpl:remote.fetchImpl,chatgptStore:store});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');const origin='http://127.0.0.1:'+app.server.address().port;
  t.after(async()=>{await app.workspace.close();app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));await app.workspace.flush();});
  const req=async(route,body)=>{const response=await fetch(origin+'/api/'+route,{method:body?'POST':'GET',headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return{status:response.status,data:await response.json()};};
  assert.equal((await fetch(origin+'/api/providers/chatgpt/start',{method:'POST'})).status,401);
  const start=await req('providers/chatgpt/start',{});assert.equal((await remote.finish(start.data)).status,200);await req('providers/chatgpt/model',{model:'fixture-chatgpt'});
  assert.equal((await req('state')).data.settings.configured,true);assert.equal((await req('state')).data.settings.hasKey,false);
  remote.mode='proposal';const chat=await req('chat',{message:'Propose a note'});assert.equal(chat.status,200,JSON.stringify(chat.data));assert.equal(chat.data.message.actions.length,1);assert.equal(chat.data.state.notes.length,0);
  const turn=JSON.parse(remote.requests.filter(r=>r.url===RESOURCE+'/responses').at(-1).options.body);assert.ok(turn.input.some(i=>i.encrypted_content==='fixture-encrypted-reasoning'));assert.equal(turn.input.at(-1).type,'function_call_output');
  remote.mode='answer';const agent=await req('features/agents',{agent:'Alice',prompt:'Say hello'});assert.equal(agent.status,200);let run;for(let i=0;i<80;i++){run=(await req('features/status')).data.runs.find(r=>r.id===agent.data.run.id);if(run.status==='done')break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(run.status,'done');assert.equal(run.result,'Fixture ChatGPT answer');
  remote.mode='visual';const visual=await req('features/visuals/generate',{prompt:'A chart'});assert.equal(visual.status,200,JSON.stringify(visual.data));
  remote.mode='quota';const failed=await req('chat',{message:'Quota test'});assert.equal(failed.status,429);assert.equal(failed.data.code,'usage_limit');assert.equal(remote.requests.filter(r=>r.url.endsWith('/chat/completions')).length,0);
  const before=remote.requests.length;assert.equal((await req('features/voice/realtime',{sdp:'fixture'})).status,409);assert.equal(remote.requests.length,before);
  const exported=JSON.stringify((await req('export')).data),saved=await fs.readFile(path.join(dataDir,'workspace.json'),'utf8');for(const token of remote.tokens){assert.ok(!exported.includes(token));assert.ok(!saved.includes(token));}assert.ok(!exported.includes('id_token'));
  assert.equal((await req('providers/chatgpt/status')).data.active.lastVerifiedModel,'fixture-chatgpt');
  remote.mode='agent-review';const review=await req('features/agents',{agent:'Bob',prompt:'Propose a file'});let waiting;
  for(let i=0;i<80;i++){waiting=(await req('features/status')).data.runs.find(r=>r.id===review.data.run.id);if(waiting.status==='awaiting_approval')break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting.status,'awaiting_approval');
  await req('settings',{providerKind:'api'});
  for(let i=0;i<80;i++){waiting=(await req('features/status')).data.runs.find(r=>r.id===review.data.run.id);if(waiting.status==='stopped')break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(waiting.status,'stopped');assert.equal(waiting.history.length,0);
});
