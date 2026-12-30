'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createPreviewServer}=require('../preview.cjs');
test('offline voice greets immediately and normal voice replies use a compact spoken context',async t=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-offline-voice-'));const calls=[];
 const app=createPreviewServer({dataDir,fetchImpl:async()=>{throw Error('Unexpected cloud brain call');},localBrainFactory:()=>({status:()=>({installed:true,ready:true}),start:async()=>({ready:true}),stop:async()=>{},close:async()=>{},complete:async(messages,options)=>{calls.push({messages,options});return{content:'A short spoken answer.',local:true};}})});
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await app.workspace.close();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));await app.workspace.flush();});
 const api=async(route,body)=>{const response=await fetch('http://127.0.0.1:'+app.server.address().port+'/api/'+route,{method:'POST',headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(response.status,200);return response.json();};
 await api('features/local-brain/configure',{brainMode:'offline',threads:3,maxTokens:160});
 const greeting=await api('features/voice/turn',{text:'(The voice channel has just opened. Greet me in one short line.)'});
 assert.match(greeting.text,/Hello, I'm Stonic/);assert.equal(calls.length,0,'Opening the voice call should not wait for CPU inference');
 const prior=Array.from({length:10},(_,i)=>({role:i%2?'assistant':'user',content:'Earlier reference '.repeat(100)}));
 const answer=await api('features/voice/turn',{messages:[...prior,{role:'user',content:'How are you?'}]});
 assert.equal(answer.text,'A short spoken answer.');assert.equal(calls.length,1);const call=calls[0];assert.equal(call.options.maxTokens,96);assert.ok(call.options.system.length<650);assert.match(call.options.system,/no markdown or stage directions/);assert.ok(call.messages.length<=4);assert.equal(call.messages.at(-1).content,'How are you?');assert.ok(call.messages.slice(0,-1).every(m=>m.content.length<=240));
 const chat=await api('chat',{message:'How are you?'});assert.equal(chat.message.content,'A short spoken answer.');assert.equal(calls.at(-1).options.maxTokens,160,'Typed replies retain their configured output budget');
});
