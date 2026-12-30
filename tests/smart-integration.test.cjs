const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{once}=require('node:events');
const {fixture,store}=require('./helpers/chatgpt-fixture.cjs');
const {RESOURCE}=require('../backend/providers/chatgpt.cjs');
const secret='fixture-only-shared-gemini-key';
const reply=message=>Response.json({choices:[{message,finish_reason:message.tool_calls?.length?'tool_calls':'stop'}],usage:{total_tokens:12}});
async function app(t){
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-smart-')),remote=fixture(),google=[],voiceCalls=[];let voiceOptions,voiceReady=false;
  const voiceFactory=options=>{voiceOptions=options;return{status:()=>({configured:voiceReady,profile:{}}),configure:async input=>{voiceCalls.push(input);voiceReady=true;options.onGeminiKey(input.geminiKey);return{configured:true};},check:async()=>({configured:voiceReady,sessions:[]}),hangup:async()=>({ok:true}),stop(){voiceReady=false;},interrupt:async()=>({ok:true})};};
  const fetchImpl=async(url,options={})=>{
    if(!String(url).startsWith('https://generativelanguage.googleapis.com/'))return remote.fetchImpl(url,options);
    google.push({url,options});if(String(url).includes('/models'))return Response.json({models:[{name:'models/gemini-3.8-flash',supportedGenerationMethods:['generateContent']}]});
    const body=JSON.parse(options.body),last=body.messages.at(-1);
    if(body.messages[0]?.content.includes('Write one brief'))return reply({role:'assistant',content:'ChatGPT needs your review before it can write the file.'});
    if(last.role==='tool')return reply({role:'assistant',content:'I handed the website task to ChatGPT. Review its proposed work in Agents.'});
    if(last.content==='Make a food website')return reply({role:'assistant',content:null,tool_calls:[{id:'handoff',type:'function',function:{name:'delegate_task',arguments:JSON.stringify({prompt:'Make a food website',agent:'Alice'})}}]});
    return reply({role:'assistant',content:'This information answer came from Gemini.'});
  };
  const instance=require('../preview.cjs').createPreviewServer({dataDir,fetchImpl,chatgptStore:store,voiceFactory});instance.server.listen(0,'127.0.0.1');await once(instance.server,'listening');const origin='http://127.0.0.1:'+instance.server.address().port;
  const req=async(route,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(origin+'/api/'+route,{method,headers:{'x-workspace-token':instance.workspace.token,'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})});return{status:r.status,data:await r.json()};};
  const folder=path.join(dataDir,'projects');await fs.mkdir(folder);await req('features/settings',{workspacePath:folder},'PATCH');
  t.after(async()=>{await instance.workspace.close();instance.server.closeAllConnections();await new Promise(resolve=>instance.server.close(resolve));await instance.workspace.flush();});
  return{...instance,req,remote,google,voiceCalls,dataDir,folder,get voiceOptions(){return voiceOptions;}};
}

test('one Gemini key configures chat and original speech; ordinary chat and live brain use Gemini without a ChatGPT account',async t=>{
  const a=await app(t);const configured=await a.req('features/smart/configure',{enabled:true,apiKey:secret,chatModel:'gemini-3.8-flash'});assert.equal(configured.status,200,JSON.stringify(configured.data));assert.equal(configured.data.voice.configured,true);assert.equal(configured.data.tasks.configured,false);assert.equal(a.voiceCalls[0].geminiKey,secret);
  assert.equal(a.voiceOptions.provider().model,'gemini-3.8-flash');
  await a.req('features/profile',{name:'Hassan'},'PATCH');
  await a.req('features/characters/configure',{id:'custom_fixture',name:'Nova',gender:'female',prompt:'Be warm and concise.'});
  const chat=await a.req('chat',{message:'What is a food website?'});assert.equal(chat.status,200,JSON.stringify(chat.data));assert.equal(chat.data.message.content,'This information answer came from Gemini.');assert.equal(chat.data.state.settings.conversationProvider,'gemini');assert.equal(chat.data.state.settings.configured,true);
  const spoken=await a.voiceOptions.complete([{role:'user',content:'Explain something aloud.'}]);assert.equal(spoken.content,'This information answer came from Gemini.');
  for(const request of a.google.filter(r=>String(r.url).includes('chat/completions'))){const prompt=JSON.parse(request.options.body).messages[0].content;assert.match(prompt,/Use the name "Nova" consistently/);assert.match(prompt,/saved preferred user name is "Hassan"/);assert.match(prompt,/first-person introduction or correction in the current conversation takes precedence/);assert.match(prompt,/override conflicting character prompts, skills, memories and summaries/);assert.match(prompt,/Be warm and concise/);}
  assert.equal(a.remote.requests.filter(r=>r.url===RESOURCE+'/responses').length,0);assert.ok(a.google.every(r=>r.options.headers.Authorization==='Bearer '+secret));
  for(const name of ['workspace.json','features.json'])assert.ok(!(await fs.readFile(path.join(a.dataDir,name),'utf8')).includes(secret));assert.ok(!JSON.stringify(configured.data).includes(secret));
});

test('Gemini delegates an actual task to the connected ChatGPT executor and retains the tool review gate',async t=>{
  const a=await app(t);await a.remote.finish((await a.req('providers/chatgpt/start',{})).data);await a.req('providers/chatgpt/model',{model:'fixture-chatgpt'});a.remote.mode='agent-review';
  await a.req('features/smart/configure',{enabled:true,apiKey:secret});const response=await a.req('chat',{message:'Make a food website'});assert.equal(response.status,200,JSON.stringify(response.data));assert.match(response.data.message.content,/appear here|task card|this conversation/);assert.doesNotMatch(response.data.message.content,/handed.*ChatGPT/);
  let state;for(let i=0;i<50;i++){state=(await a.req('features/status')).data;if(state.runs[0]?.status==='awaiting_approval'&&state.smart.announcements.length)break;await new Promise(r=>setTimeout(r,20));}
  assert.equal(state.runs.length,1);assert.equal(state.runs[0].owner,'stonic');assert.equal(state.runs[0].agent,'Stonic');assert.equal(state.runs[0].status,'awaiting_approval');assert.equal(state.runs[0].approval.name,'write_file');assert.equal(state.smart.tasks.model,'fixture-chatgpt');assert.ok(a.remote.requests.some(r=>r.url===RESOURCE+'/responses'));
  await assert.rejects(fs.readFile(path.join(a.folder,'should-not-write.txt')));assert.ok(state.smart.announcements.some(x=>x.status==='awaiting_approval'));assert.ok(a.google.some(x=>JSON.parse(x.options.body).messages[0].content.includes('Write one brief')));
  await a.req('features/agents/stop',{id:state.runs[0].id});
});

test('smart mode restores its settings and encrypted shared Gemini key across restart',async t=>{
  const a=await app(t);await a.req('features/smart/configure',{enabled:true,apiKey:secret});await a.workspace.close();
  const second=require('../backend/workspace.cjs').createWorkspace({dataDir:a.dataDir,fetchImpl:async()=>{throw new Error('No network should be used');},chatgptStore:store});t.after(()=>second.close());
  const http=require('node:http');const server=http.createServer((req,res)=>second.handle(req,res,new URL(req.url,'http://localhost')));server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const result=await(await fetch('http://127.0.0.1:'+server.address().port+'/api/features/smart/status',{headers:{'x-workspace-token':second.token}})).json();assert.equal(result.enabled,true);assert.equal(result.gemini.configured,true);assert.equal(result.voice.configured,true);
});
