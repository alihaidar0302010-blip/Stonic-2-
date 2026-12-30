'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {normalizeCommand,taskReference}=require('../backend/command-intent.cjs'),{compactRecall,clipReference}=require('../backend/recall-context.cjs'),{createLocalToolPlanner,toolIntent}=require('../backend/local-tool-planner.cjs'),{shortlistTools}=require('../backend/tool-selection.cjs'),{createAgentTools}=require('../backend/agent-tools.cjs'),{createMemoryCore}=require('../backend/memory-core.cjs'),{createPreviewServer}=require('../preview.cjs');
const extraTools=require('../backend/assistant-tools.cjs').createAssistantTools({getState:()=>({})}).definitions;
const definitions=createAgentTools({extraTools,getSettings:()=>({}),getRuns:()=>[],save:async()=>{},emit:()=>{},complete:async()=>{}}).definitions;
test('polite and spoken framing preserves literal command text and avoids unnecessary planning calls',async()=>{
 const planner=createLocalToolPlanner({infer:async()=>{throw Error('Routine commands should be direct');}});
 for(const [text,name,expected]of [
  ['Hey Stonic, could you please open YouTube?','browser',{action:'open',url:'https://www.youtube.com/'}],
  ['Please, search YouTube for Urdu coding lessons','browser',{action:'open',url:'https://www.youtube.com/results?search_query=Urdu%20coding%20lessons'}],
  ['Can you search the web for Stonic AI','web_research',{query:'Stonic AI'}],
  ['Help me search my notes for Cedar42','search_notes',{query:'Cedar42'}],
  ['I need you to remember that the project code is Cedar42','save_memory',{text:'the project code is Cedar42'}],
  ['Could you create hello.txt containing "Exact TEXT: $5 and café".','write_file',{path:'hello.txt',content:'Exact TEXT: $5 and café'}],
 ]){assert.equal(toolIntent(text),true,text);const r=await planner.complete([{role:'user',content:text}],{tools:definitions});assert.equal(r.message.tool_calls[0].function.name,name);assert.deepEqual(JSON.parse(r.message.tool_calls[0].function.arguments),expected);}
 assert.equal(normalizeCommand('Please write x.txt containing "Can you please keep THIS"'),'write x.txt containing "Can you please keep THIS"');
 for(const text of ['I remember my grandmother','Help me write a poem','Could you explain browser cookies?','"Open YouTube"'])assert.equal(toolIntent(text),false,text);
});
test('follow-ups refer only to one verified item in the current conversation',()=>{
 const run={id:'run-one',owner:'stonic',chatId:'chat-one',status:'done',history:[{name:'write_file',args:{path:'report.txt'},result:{written:'report.txt'}}]};
 assert.equal(taskReference('Could you read it and summarize it.',{runs:[run],chatId:'chat-one'}).prompt,'Read "report.txt" and summarize it.');
 assert.equal(taskReference('Open that file',{runs:[run],chatId:'chat-one'}).prompt,'Open "report.txt"');
 assert.equal(taskReference('Read it',{runs:[run],chatId:'another-chat'}).needsInput,true);
 assert.equal(taskReference('Read it',{runs:[{...run,history:[{name:'write_file',args:{path:'not-written.txt'},result:{error:'Declined'}}]}],chatId:'chat-one'}).needsInput,true);
 assert.equal(taskReference('Read it',{runs:[{...run,history:[...run.history,{name:'read_file',args:{path:'another.txt'},result:'Contents'}]}],chatId:'chat-one'}).needsInput,true);
 assert.equal(taskReference('I read it yesterday',{runs:[run],chatId:'chat-one'}),null);
 const site={...run,history:[{name:'browser',args:{action:'open',url:'https://example.com/'},result:{url:'https://example.com/'}}]};assert.equal(taskReference('Open it',{runs:[site],chatId:'chat-one'}).prompt,'Open https://example.com/');
});
test('compact recall budgets contain evidence rather than empty-search instructions',()=>{
 assert.equal(compactRecall([],{items:[],text:'MEMORY SEARCH: NOTHING FOUND'}),'');
 const context=compactRecall([{items:[{kind:'turn',speaker:'user',text:'Project code is Old42',when:1,id:1,context:[{id:2,speaker:'user',text:'Correction: project code is New51',when:2}]},{kind:'turn',speaker:'assistant',text:'I definitely finished the task',when:3},{kind:'turn',speaker:'user',text:'Project code is Old42',when:1,id:1},{kind:'turn',speaker:'user',text:'Correction: project code is New51',when:2,id:2}]}],{items:[]},{limit:360});
 assert.match(context,/New51/);assert.ok(context.indexOf('New51')<context.indexOf('Old42'));assert.ok(!context.includes('definitely finished'));assert.ok(context.length<=360);
 const long='BEGIN '+('middle '.repeat(200))+' FINAL CONSTRAINT: use Urdu';const clipped=clipReference(long,160);assert.ok(clipped.length<=160);assert.match(clipped,/BEGIN/);assert.match(clipped,/FINAL CONSTRAINT: use Urdu/);
});
test('tool selection keeps useful descriptions and explicitly named native tools remain reachable',async()=>{
 const candidates=shortlistTools('Click the search button in my browser',definitions);assert.ok(candidates.some(d=>d.function.name==='browser'));assert.ok(candidates.length<definitions.length/2);
 const native={type:'function',function:{name:'hermes_fixture',description:'An explicit native fixture',parameters:{type:'object',properties:{path:{type:'string'}},required:['path'],additionalProperties:false}}};let calls=0;
 const planner=createLocalToolPlanner({infer:async()=>{calls++;return{content:'{"path":"sample.txt"}',finishReason:'stop'};}});
 const result=await planner.complete([{role:'user',content:'Could you use hermes_fixture to inspect sample.txt'}],{tools:[...definitions,native]});assert.equal(calls,1);assert.equal(result.message.tool_calls[0].function.name,'hermes_fixture');
});
test('an already completed direct action is recognized despite JSON formatting or field order',async()=>{
 const planner=createLocalToolPlanner({infer:async()=>{throw Error('Do not plan the same browser action again');}});
 const result=await planner.complete([{role:'user',content:'Please open https://example.com/'},{role:'assistant',tool_calls:[{id:'one',function:{name:'browser',arguments:'{ "url": "https://example.com/", "action": "open" }'}}]},{role:'tool',tool_call_id:'one',content:'{"url":"https://example.com/"}'}],{tools:definitions});assert.equal(result.message.tool_calls,undefined);
});
test('same-chat search filters before its candidate limit in a crowded memory database',async t=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-crowded-recall-'));const memory=createMemoryCore({dataDir,getSettings:()=>({autoMemory:true,memoryDigestEnabled:false}),complete:async()=>{throw Error('Recall must stay local');}});t.after(()=>memory.close());
 for(let i=0;i<120;i++)memory.core.appendTurns({channel:'hermes',sessionId:'foreign-'+i,turns:[{speaker:'user',text:'project launch code'}]});
 memory.core.appendTurns({channel:'hermes',sessionId:'owner',turns:[{speaker:'user',text:'The project launch code is Cedar42 and the product is a cyan notebook.'}]});
 memory.core.appendTurns({channel:'hermes',sessionId:'owner',turns:[{speaker:'assistant',text:'Noted.'},{speaker:'user',text:'Correction: the project launch code is Orion51.'}]});
 const result=await memory.recall('project launch code',{channel:'hermes',sessionId:'owner'});assert.ok(result.items.some(i=>i.text.includes('Cedar42')));assert.match(compactRecall([result],{items:[]}),/Orion51/);assert.ok(result.items.every(i=>i.sessionKey===require('../backend/memory/store').sessionKey('hermes','owner')));
});
test('offline recall restores old same-chat typed and voice facts, honors sharing, and asks about ambiguous targets',async t=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-brain-context-')),captured=[];
 const localBrainFactory=()=>({status:()=>({installed:true,ready:true,running:true,busy:false}),start:async()=>({ready:true}),stop:async()=>{},close:async()=>{},complete:async(messages,options)=>{captured.push({messages,options});return{content:'A fixture reply.',message:{role:'assistant',content:'A fixture reply.'},local:true};}});
 const app=createPreviewServer({dataDir,localBrainFactory,fetchImpl:async()=>{throw Error('No external model calls');}});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await app.workspace.close();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));await app.workspace.flush();});
 const api=async(route,method='GET',body)=>{const r=await fetch('http://127.0.0.1:'+app.server.address().port+'/api/'+route,{method,headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await r.json();assert.equal(r.status,200,JSON.stringify(value));return value;};
 await api('features/local-brain/configure','POST',{brainMode:'offline'});await api('settings','POST',{shareMemory:true});await api('features/settings','PATCH',{autoMemory:true});
 const chat=await api('chat','POST',{message:'My project launch code is Cedar42.'});
 await api('features/voice/transcript','POST',{chatId:chat.chatId,sessionId:randomUUID(),messages:[{id:randomUUID(),role:'user',content:'My voice project nickname is Pineapple17.'}]});
 for(let i=0;i<8;i++)await api('chat','POST',{chatId:chat.chatId,message:'A different small topic number '+i});
 await api('features/voice/turn','POST',{chatId:chat.chatId,text:'What is my project launch code?'});assert.match(captured.at(-1).options.system,/Cedar42/);
 await api('chat','POST',{chatId:chat.chatId,message:'What is my voice project nickname?'});assert.match(captured.at(-1).options.system,/Pineapple17/);
 const unrelated=await api('chat','POST',{message:'What is my project launch code?'});assert.ok(!captured.at(-1).options.system.includes('Cedar42'),'Other chats should not borrow raw turns');
 await api('settings','POST',{shareMemory:false});await api('chat','POST',{chatId:chat.chatId,message:'What is my project launch code?'});assert.ok(!captured.at(-1).options.system.includes('Cedar42'));
 const before=captured.length,response=await api('chat','POST',{chatId:unrelated.chatId,message:'Read it'});assert.match(response.message.content,/Which file/);assert.equal(captured.length,before);assert.equal((await api('features/status')).runs.length,0);
});

test('a contextual file follow-up still goes through real task review before reading',async t=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-reference-review-')),chatId=randomUUID(),oldId=randomUUID();await fs.writeFile(path.join(dataDir,'report.txt'),'VERIFIED_REFERENCE_FIXTURE');
 await fs.writeFile(path.join(dataDir,'workspace.json'),JSON.stringify({chats:[{id:chatId,title:'Fixture',messages:[]}]}));
 await fs.writeFile(path.join(dataDir,'features.json'),JSON.stringify({settings:{brainMode:'offline',taskEngine:'stonic',workspacePath:dataDir},runs:[{id:oldId,owner:'stonic',chatId,status:'done',prompt:'Create report.txt',history:[{name:'write_file',args:{path:'report.txt'},result:{written:'report.txt'}}]}]}));
 const app=createPreviewServer({dataDir,localBrainFactory:()=>({status:()=>({installed:true,ready:true,running:true}),start:async()=>({ready:true}),close:async()=>{},complete:async()=>{throw Error('No inference needed for a verified reference');}}),fetchImpl:async()=>{throw Error('No external model calls');}});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(async()=>{await app.workspace.close();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));});
 const api=async(route,body)=>{const response=await fetch('http://127.0.0.1:'+app.server.address().port+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
 const answer=await api('chat',{chatId,message:'Could you read it?'}),id=answer.message.taskRunIds[0];let run;for(let i=0;i<80;i++){run=(await api('features/status')).runs.find(r=>r.id===id);if(run.status==='awaiting_approval')break;await new Promise(r=>setTimeout(r,15));}
 assert.equal(run.approval.name,'read_file');assert.equal(run.approval.args.path,'report.txt');assert.equal(run.history.length,0);await api('features/agents/review',{id,approvalId:run.approval.id,allow:true});for(let i=0;i<80;i++){run=(await api('features/status')).runs.find(r=>r.id===id);if(run.status==='done')break;await new Promise(r=>setTimeout(r,15));}assert.equal(run.status,'done');assert.match(run.result,/VERIFIED_REFERENCE_FIXTURE/);
});

test('polite reminders, quiet controls and navigation work without an AI provider',async t=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-polite-controls-'));let external=0;
 const app=createPreviewServer({dataDir,fetchImpl:async()=>{external++;throw Error('No provider needed');}});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(async()=>{await app.workspace.close();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));});const events=[];app.workspace.features.events.subscribe(e=>events.push(e));
 const api=async(route,body)=>{const r=await fetch('http://127.0.0.1:'+app.server.address().port+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:r.status,data:await r.json()};};
 const reminder=await api('chat',{message:'Could you remind me to drink water in five minutes'});assert.equal(reminder.status,200);assert.match(reminder.data.message.content,/Reminder set/);
 const navigation=await api('chat',{message:'Hey Stonic, can you please open settings?'});assert.equal(navigation.status,200);assert.ok(events.some(e=>e.type==='assistant.command'&&e.data.command==='settings'));
 assert.equal((await api('chat',{message:'Could you keep quiet for five minutes?'})).status,200);assert.equal((await api('features/status')).data.quiet.active,true);
 assert.equal((await api('chat',{message:'Could you resume speaking?'})).status,200);assert.equal((await api('features/status')).data.quiet.active,false);
 const quote=await api('chat',{message:'He said "set a reminder for five minutes"'});assert.equal(quote.status,409);assert.equal((await api('features/reminders')).data.items.length,1);assert.equal(external,0);
});
