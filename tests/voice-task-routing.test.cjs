'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createAgentTools}=require('../backend/agent-tools.cjs'),{createLocalToolPlanner}=require('../backend/local-tool-planner.cjs'),{createVoiceBrainBridge}=require('../backend/voice-brain-bridge.cjs');
test('spoken blueprints in Hindi and English request Visual Hub directly, never an unrelated web search',async()=>{
 const tools=createAgentTools({getSettings:()=>({}),getRuns:()=>[],save:async()=>{},emit:()=>{},complete:async()=>{}}).definitions,planner=createLocalToolPlanner({infer:()=>{throw Error('A clear visual request needs no classifier');}});
 for(const prompt of ['गाड़ी सेडान की ब्लूप्रिंट बनाओ।','Make a blueprint for a 2020 Corolla.']){const result=await planner.complete([{role:'user',content:prompt}],{tools});const call=result.message.tool_calls[0];assert.equal(call.function.name,'visual');assert.deepEqual(JSON.parse(call.function.arguments),{action:'create',prompt});}
});
test('original voice brain turns retain the selected conversation without exposing it to Python request fields',async t=>{
 let received;const bridge=createVoiceBrainBridge({complete:async(_messages,options)=>{received=options.chatId;return{content:'Verified answer.'};}});t.after(()=>bridge.stop());const c=await bridge.start(),chatId='12345678-1234-1234-1234-123456789012';bridge.setConversation({chatId});const r=await fetch(c.url+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'Did you complete the task?'}]})});assert.equal(r.status,200);assert.equal(received,chatId);await r.json();bridge.setConversation({chatId:'invalid'});await fetch(c.url+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'Hello'}]})});assert.equal(received,undefined);
});
