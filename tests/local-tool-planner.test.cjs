'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createLocalToolPlanner,toolIntent,validateArguments,BROWSER_FIELDS}=require('../backend/local-tool-planner.cjs');
const {createAgentTools}=require('../backend/agent-tools.cjs');
const definitions=createAgentTools({getSettings:()=>({}),getRuns:()=>[],save:async()=>{},emit:()=>{},complete:async()=>{}}).definitions;
const infer=value=>async()=>({content:JSON.stringify(value),finishReason:'stop'});
test('local routing distinguishes actions from ordinary conversation and explanations',()=>{
 for(const text of ['Create a website','Read my files','What is in my clipboard?','Show system information','Search YouTube for Stonic','Save a note','Use scrapling_list_sessions','फोल्डर खोलो'])assert.equal(toolIntent(text),true,text);
 for(const text of ['Hello','How do I create a website?','Explain browser cookies','Write a poem','Make me laugh','List ten ideas','What is 17 times 23?','What can you do with files?','Which tools do you have?','Use your imagination'])assert.equal(toolIntent(text),false,text);
});
test('direct local plans preserve literal text and never execute an action',async()=>{
 const planner=createLocalToolPlanner({infer:()=>{throw Error('No model needed');}});
 for(const [request,name,args]of [['Show system information','system_info',{}],['List my files','list_files',{path:'.'}],['Read "notes.txt"','read_file',{path:'notes.txt'}],['Create hello.txt containing "hello offline".','write_file',{path:'hello.txt',content:'hello offline'}],['Use terminal to run this PowerShell command: Write-Output "literal text"','terminal',{command:'Write-Output "literal text"'}],['Use plugin with name "fixture" and input "literal input".','plugin',{name:'fixture',input:'literal input'}],['Use computer to describe my screen','computer',{task:'describe my screen'}]]){
  const result=await planner.complete([{role:'user',content:request}],{tools:definitions});assert.equal(result.message.tool_calls[0].function.name,name);assert.deepEqual(JSON.parse(result.message.tool_calls[0].function.arguments),args);
 }
});
test('tool choices and arguments use constrained schemas; unknown fields cannot reach review',async()=>{
 let count=0;const planner=createLocalToolPlanner({infer:async(m,o)=>{count++;assert.equal(o.calculator,false);assert.ok(o.responseSchema);return{content:JSON.stringify(count===1?{tool:'terminal'}:{command:'Get-Date'}),finishReason:'stop'};}});
 const result=await planner.complete([{role:'user',content:'Run a command to check the date.'}],{tools:definitions});assert.equal(count,2);assert.equal(result.message.tool_calls[0].function.name,'terminal');
 await assert.rejects(createLocalToolPlanner({infer:infer({tool:'invented_tool'})}).complete([{role:'user',content:'Do a task'}],{tools:definitions}),/allowed tool values/);
 assert.throws(()=>validateArguments({path:'x',script:'unexpected'},definitions.find(d=>d.function.name==='read_file').function.parameters),/Unknown tool argument/);
});
test('every original browser action has a compact argument route with the original fields',async()=>{
 const browser=definitions.find(item=>item.function.name==='browser');assert.deepEqual(Object.keys(BROWSER_FIELDS).sort(),browser.function.parameters.properties.action.enum.toSorted());
 for(const action of browser.function.parameters.properties.action.enum){
  let step=0;const planner=createLocalToolPlanner({infer:async(m,o)=>{step++;if(step===3)for(const field of BROWSER_FIELDS[action])assert.ok(o.responseSchema.properties[field],action+': '+field);return{content:JSON.stringify(step===1?{tool:'browser'}:step===2?{action}:{action}),finishReason:'stop'};}});
  const result=await planner.complete([{role:'user',content:'Perform the requested browser action.'}],{tools:definitions});assert.equal(JSON.parse(result.message.tool_calls[0].function.arguments).action,action);
 }
});
test('an explicitly named tool skips classification while its arguments still use the schema',async()=>{
 const tool={type:'function',function:{name:'scrapling_fixture',description:'Fixture fetch',parameters:{type:'object',properties:{url:{type:'string'}},required:['url'],additionalProperties:false}}};let calls=0;
 const planner=createLocalToolPlanner({infer:async(m,o)=>{calls++;assert.ok(o.responseSchema.properties.url);assert.equal(o.responseSchema.properties.tool,undefined);return{content:'{"url":"http://127.0.0.1/"}',finishReason:'stop'};}});
 const result=await planner.complete([{role:'user',content:'Use scrapling_fixture to fetch http://127.0.0.1/'}],{tools:[tool]});assert.equal(calls,1);assert.equal(result.message.tool_calls[0].function.name,'scrapling_fixture');
});
test('a wildcard from local directory planning is normalized before review, not treated as a file path',async()=>{
 let step=0;const planner=createLocalToolPlanner({infer:async()=>({content:JSON.stringify(++step===1?{tool:'search_files'}:{query:'hello',path:'*'}),finishReason:'stop'})});
 const result=await planner.complete([{role:'user',content:'Search files for hello'}],{tools:definitions});assert.deepEqual(JSON.parse(result.message.tool_calls[0].function.arguments),{query:'hello',path:'.'});
});
test('failed or declined tool results terminate truthfully; repeated successful actions are not re-run',async()=>{
 const call={id:'fixture',type:'function',function:{name:'write_file',arguments:JSON.stringify({path:'hello.txt',content:'hello offline'})}},messages=[{role:'user',content:'Create hello.txt containing "hello offline".'},{role:'assistant',tool_calls:[call]},{role:'tool',tool_call_id:'fixture',content:JSON.stringify({error:'The user declined this action.'})}];
 const planner=createLocalToolPlanner({infer:()=>{throw Error('Must not plan around a refusal');}});const declined=await planner.complete(messages,{tools:definitions});assert.equal(declined.failed,true);assert.match(declined.content,/declined/);assert.equal(declined.message.tool_calls,undefined);
 messages.at(-1).content=JSON.stringify({written:'hello.txt'});const done=await planner.complete(messages,{tools:definitions});assert.match(done.content,/written/);assert.equal(done.message.tool_calls,undefined);
});
test('a completed single search stops at its verified result; an explicit next action can continue',async()=>{
 const call={id:'search',type:'function',function:{name:'search_files',arguments:'{"query":"hello","path":"."}'}},messages=[{role:'user',content:'Search files for hello'},{role:'assistant',tool_calls:[call]},{role:'tool',tool_call_id:'search',content:'{"matches":[{"path":"hello.txt"}]}'}];
 const stopped=await createLocalToolPlanner({infer:()=>{throw Error('Must not propose extra actions');}}).complete(messages,{tools:definitions});assert.equal(stopped.message.tool_calls,undefined);assert.match(stopped.content,/hello.txt/);
 messages[0].content+=' then open the matching file';let step=0;const continued=await createLocalToolPlanner({infer:async()=>({content:JSON.stringify(++step===1?{tool:'open_path'}:{path:'hello.txt'}),finishReason:'stop'})}).complete(messages,{tools:definitions});assert.equal(continued.message.tool_calls[0].function.name,'open_path');
});
test('requested summaries use verified tool data and only the local inference path',async()=>{
 let called=0;const planner=createLocalToolPlanner({infer:async(messages,options)=>{called++;assert.match(messages[0].content,/Cedar42/);assert.equal(options.calculator,false);assert.equal(options.tools,undefined);return{content:'The project code is Cedar42.',finishReason:'stop'};}});
 const result=await planner.complete([{role:'user',content:'Read "notes.txt" and summarize it.'},{role:'assistant',tool_calls:[{id:'read',function:{name:'read_file',arguments:'{"path":"notes.txt"}'}}]},{role:'tool',tool_call_id:'read',content:'"The project code is Cedar42."'}],{tools:definitions});assert.equal(called,1);assert.match(result.content,/Cedar42/);assert.equal(result.summarized,true);assert.equal(result.message.tool_calls,undefined);
});
test('breed data attribution survives a locally generated comparison',async()=>{
 const planner=createLocalToolPlanner({infer:async()=>({content:'The fixture compares two breeds.',finishReason:'stop'})});const response=await planner.complete([{role:'user',content:'Compare breed health'},{role:'assistant',tool_calls:[{id:'breeds',function:{name:'breed_health',arguments:'{"breeds":["a","b"]}'}}]},{role:'tool',tool_call_id:'breeds',content:'{"breeds":[{"breed":"a"},{"breed":"b"}]}'}],{tools:definitions});assert.equal(response.sources[0].url,'https://breedhealthscore.com/');assert.match(response.content,/CC BY 4\.0/);
});
