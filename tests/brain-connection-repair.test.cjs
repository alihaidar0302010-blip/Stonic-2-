'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{randomUUID}=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
const {createPreviewServer}=require('../preview.cjs'),{taskDialogue}=require('../backend/task-dialogue.cjs'),{toolIntent,createLocalToolPlanner}=require('../backend/local-tool-planner.cjs');
const brain=()=>({status:()=>({installed:true,ready:true,running:true,busy:false}),start:async()=>({ready:true}),stop:async()=>{},close:async()=>{},complete:async()=>({content:'Fixture answer.',message:{role:'assistant',content:'Fixture answer.'},local:true})});
test('voice turns persist with typed chat, deduplicate retries, and reach local Memory Core without cloud digestion',async t=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-history-regression-'));let cloud=0;
 const inference=[];const localBrainFactory=()=>{const instance=brain();instance.complete=async messages=>{inference.push(messages);return{content:'Fixture answer.',message:{role:'assistant',content:'Fixture answer.'},local:true};};return instance;};const app=createPreviewServer({dataDir,localBrainFactory,fetchImpl:async()=>{cloud++;throw Error('No external calls expected');}});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await app.workspace.close();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));await app.workspace.flush();});
 const api=async(route,method='GET',body)=>{const r=await fetch('http://127.0.0.1:'+app.server.address().port+'/api/'+route,{method,headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const v=await r.json();assert.equal(r.status,200,JSON.stringify(v));return v;};
 await api('features/local-brain/configure','POST',{brainMode:'offline'});await api('features/settings','PATCH',{autoMemory:true,taskEngine:'hermes'});
 const chat=await api('chat','POST',{message:'Hello fixture'}),sessionId=randomUUID(),messages=[{id:randomUUID(),role:'user',content:'A unique spoken memory fixture',createdAt:new Date().toISOString()},{id:randomUUID(),role:'assistant',content:'A unique spoken reply fixture',createdAt:new Date().toISOString()}];
 await api('features/voice/turn','POST',{chatId:chat.chatId,text:'What was my typed greeting?'});assert.ok(inference.at(-1).some(m=>m.content==='Hello fixture'),'Voice needs the same recent typed conversation');
 const saved=await api('features/voice/transcript','POST',{chatId:chat.chatId,sessionId,messages});assert.equal(saved.saved,2);assert.equal(saved.memory.added,2);assert.equal((await api('features/voice/transcript','POST',{chatId:chat.chatId,sessionId,messages})).saved,0);
 await app.workspace.flush();const stored=JSON.parse(await fs.readFile(path.join(dataDir,'workspace.json'),'utf8'));assert.equal(stored.chats.find(c=>c.id===chat.chatId).messages.length,4);
 const db=new DatabaseSync(path.join(dataDir,'memory-core','memory.db'),{readOnly:true});try{assert.equal(db.prepare('SELECT COUNT(*) AS n FROM turns').get().n,4);}finally{db.close();}
 const status=await api('features/status');assert.equal(status.settings.autoMemory,true);assert.equal(status.smart.effectiveTaskEngine,'hermes');assert.equal(cloud,0);
});
test('ordinary statements and reviews of books do not become actions or task status',()=>{
 const pending={id:'fixture',owner:'stonic',chatId:'one',prompt:'Sedan blueprint',status:'awaiting_approval',approval:{name:'visual'}};
 for(const q of ['Did you finish school?','Have you done yoga today?','Open a review of this book','Show a movie review'])assert.equal(taskDialogue(q,{runs:[pending],chatId:'one'}),null,q);
 for(const q of ['I remember my grandmother','Today I read a book','What did you create yesterday?'])assert.equal(toolIntent(q),false,q);
 for(const q of ['Open YouTube','Please create a file','Can you open Google?','गाड़ी की ब्लूप्रिंट बनाओ।'])assert.equal(toolIntent(q),true,q);
 assert.match(taskDialogue('Did you finish the task?',{runs:[pending],chatId:'one'}).content,/Waiting for your review/);
 assert.equal(taskDialogue('Did you finish school?',{runs:[pending]}),null);
});
test('friendly website commands produce reviewed browser proposals without model inference',async()=>{
 const planner=createLocalToolPlanner({infer:async()=>{throw Error('Friendly sites should not need classification');}}),tool={type:'function',function:{name:'browser',parameters:{type:'object',properties:{action:{type:'string',enum:['open']},url:{type:'string'}},required:['action','url'],additionalProperties:false}}};
 const result=await planner.complete([{role:'user',content:'Open YouTube'}],{tools:[tool]});const call=result.message.tool_calls[0];assert.equal(call.function.name,'browser');assert.deepEqual(JSON.parse(call.function.arguments),{action:'open',url:'https://www.youtube.com/'});
});
