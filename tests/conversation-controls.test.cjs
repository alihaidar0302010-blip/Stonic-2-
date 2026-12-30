'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {parseQuietCommand,createConversationControls}=require('../backend/conversation-controls.cjs');
const {parseReminderCommand}=require('../backend/reminders.cjs');
const {detectCaptureRequest,missingImageReference}=require('../backend/capture-context.cjs');
const {researchFailure,safeSources}=require('../backend/research-health.cjs');
test('quiet requests are controls, while water-after requests are real reminders',()=>{
 for(const text of ['Just keep quiet for 5 minutes.','Stonic, please stay silent for five minutes.','Stop talking for 300 seconds']){assert.deepEqual(parseQuietCommand(text),{action:'quiet',seconds:300});assert.equal(parseReminderCommand(text),null);}
 assert.deepEqual(parseReminderCommand('Remind me for water after 5 minutes.'),{action:'create',afterSeconds:300,text:'water'});
 assert.deepEqual(parseReminderCommand('Remind me to drink water after five minutes.'),{action:'create',afterSeconds:300,text:'drink water'});
 for(const text of ['How can I keep quiet for 5 minutes?','She said keep quiet for 5 minutes','Set a reminder for 5 minutes','Be quiet for 0 seconds'])assert.equal(parseQuietCommand(text),null);
 assert.deepEqual(parseQuietCommand('Resume speaking.'),{action:'resume'});
});
test('temporary quiet mode expires or resumes without a reminder or a spoken wake-up',()=>{
 let time=1000;const events=[],controls=createConversationControls({now:()=>time,emit:(type,data)=>events.push({type,data})});
 controls.apply('Just keep quiet for 5 minutes');assert.deepEqual(controls.status(),{active:true,until:301000});
 time=300999;assert.equal(controls.status().active,true);time=301000;assert.deepEqual(controls.status(),{active:false,until:null});
 controls.apply('Stop talking');assert.equal(controls.status().until,null);controls.apply('resume speaking');assert.equal(controls.status().active,false);
 assert.ok(events.every(event=>event.type==='assistant.quiet'));controls.close();
});
test('image references need a real attachment; explicit screen requests still require a preview',()=>{
 assert.equal(missingImageReference([{role:'user',content:'Tell me about this image.'}]),true);
 assert.equal(missingImageReference([{role:'user',content:'Explain image compression.'}]),false);
 assert.equal(detectCaptureRequest('Tell me about my screen.'),'screen');
 assert.equal(missingImageReference([{role:'user',content:[{type:'text',text:'Tell me about this image.'},{type:'image_url',image_url:{url:'data:image/png;base64,aGVsbG8='}}]}]),false);
 assert.equal(detectCaptureRequest('Tell me about this image.'),null);
});
test('research diagnostics contain fixed public explanations and safe source links',()=>{
 for(const status of [400,401,403,404,429,503]){const failure=researchFailure({status,message:'google_search unsupported api_key=PRIVATE_FIXTURE',code:'gemini_provider_error'});assert.equal(failure.httpStatus,status);assert.doesNotMatch(JSON.stringify(failure),/PRIVATE_FIXTURE/);}
 assert.match(researchFailure({status:429}).message,/usage limit/);
 assert.match(researchFailure({code:'web_research_unverified'}).message,/no verifiable source/);
 assert.deepEqual(safeSources([{url:'javascript:alert(1)'},{url:'https://secret:password@example.com'},{url:'https://example.com/source',title:'Official company'},{url:'https://example.com/source'}]),[{url:'https://example.com/source',title:'Official company'}]);
});
test('chat and original voice share quiet mode, local reminders and honest missing-image responses',async t=>{
 const dataDir=await fsp.mkdtemp(path.join(os.tmpdir(),'stonic-controls-'));let voice,providerCalls=0;
 const app=require('../preview.cjs').createPreviewServer({dataDir,fetchImpl:async()=>{providerCalls++;throw Error('No provider should be needed');},voiceFactory:options=>{voice=options;return{status:()=>({configured:false,profile:{}}),hangup:async()=>({ok:true}),stop(){}};}});
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await app.workspace.close();app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));await app.workspace.flush();assert.ok(path.relative(os.tmpdir(),dataDir).startsWith('stonic-controls-'));await fsp.rm(dataDir,{recursive:true,force:true,maxRetries:3});});
 const origin='http://127.0.0.1:'+app.server.address().port;
 const req=async(route,body)=>{const res=await fetch(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:res.status,data:await res.json()};};
 const quiet=await req('chat',{message:'Just keep quiet for 5 minutes.'});assert.equal(quiet.status,200);assert.match(quiet.data.message.content,/stay quiet for 5 minutes/);assert.doesNotMatch(quiet.data.message.content,/reminder|notify|five minutes are up/i);
 assert.equal((await req('features/reminders')).data.items.length,0);assert.equal((await req('features/status')).data.quiet.active,true);
 const silent=await voice.complete([{role:'user',content:'Random room speech'}]);assert.equal(silent.content,'');assert.equal(silent.suppressed,true);
 const noAudio=await req('features/voice/original/speak',{text:'A quiet typed reply'});assert.equal(noAudio.data.suppressed,true);
 const missing=await req('chat',{message:'Tell me about this image.'});assert.equal(missing.status,200);assert.match(missing.data.message.content,/Attach it with the paperclip/);
 const resume=await voice.complete([{role:'user',content:'Resume speaking.'}]);assert.match(resume.content,/back on/);
 const water=await voice.complete([{role:'user',content:'Remind me for water after 5 minutes.'}]);assert.match(water.content,/Reminder set in 5 minutes: water/);assert.equal((await req('features/reminders')).data.items.length,1);
 const image=await voice.complete([{role:'user',content:'Tell me about this image.'}]);assert.match(image.content,/don’t have an image attached/);assert.equal(providerCalls,0);
});
