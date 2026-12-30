'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{once}=require('node:events');
const {parseReminderCommand,createReminders}=require('../backend/reminders.cjs');
const {createMemoryCore}=require('../backend/memory-core.cjs');
const {createSmartRouter}=require('../backend/smart-router.cjs');

test('only explicit complete relative reminder commands take the local path',()=>{
  assert.deepEqual(parseReminderCommand('Set a reminder for 5 minutes.'),{action:'create',afterSeconds:300,text:'Your reminder is due.'});
  assert.deepEqual(parseReminderCommand('Remind me to drink water in five minutes'),{action:'create',afterSeconds:300,text:'drink water'});
  for(const text of ['What are','How do I set a reminder for 5 minutes?','He said “set a reminder for 5 minutes”','Set a reminder for 5 minutes, or perhaps ten','Do not set a reminder for 5 minutes'])assert.equal(parseReminderCommand(text),null,text);
});

async function fixture(t){
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-reminders-'));let time=Date.now();const events=[];
  const memory=createMemoryCore({dataDir,now:()=>time,getSettings:()=>({autoMemory:false}),complete:async()=>{throw Error('No AI needed');}});t.after(()=>memory.close());
  const options={core:memory.core,now:()=>time,getTimeZone:()=> 'Asia/Karachi',emit:(type,data)=>events.push({type,data})};
  return{service:createReminders(options),memory,events,options,advance:ms=>{time+=ms;}};
}

test('timed reminders persist exact due times, allow repeated labels and fire once across scheduler restarts',async t=>{
  const f=await fixture(t),before=Date.parse(f.service.clock().now),first=f.service.create({text:'Water',afterSeconds:300}),second=f.service.create({text:'Water',afterSeconds:600});
  assert.notEqual(first.reminder.id,second.reminder.id);assert.equal(Date.parse(first.reminder.dueAt),before+300000);assert.equal(f.service.list().items.length,2);
  f.advance(299000);f.service.tick();assert.equal(f.events.length,0);f.advance(1000);f.service.tick();assert.equal(f.events.length,1);assert.equal(f.events[0].type,'reminder.due');
  createReminders(f.options).tick();assert.equal(f.events.length,1);assert.equal(f.service.list().items.length,1);
  f.service.cancel(second.reminder.id);f.advance(600000);f.service.tick();assert.equal(f.events.length,1);assert.equal(f.service.list().items.length,0);
});

test('reminder validation and locked state cannot save invalid or ambiguous schedules',async t=>{
  const f=await fixture(t);
  for(const input of [{text:'Water',afterSeconds:0},{text:'Water',afterSeconds:NaN},{text:'Water',dueAt:'2030-01-01T10:00'},{text:'Water',afterSeconds:300,dueAt:new Date().toISOString()},{text:'',afterSeconds:300}])assert.throws(()=>f.service.create(input));
  assert.equal(f.service.list().items.length,0);assert.throws(()=>createReminders({...f.options,isLocked:()=>true}).create({text:'Water',afterSeconds:300}),/Unlock/);
});

test('chat and the original voice brain save a five minute reminder without a provider or agent run',async t=>{
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-reminder-chat-'));let voice;
  const app=require('../preview.cjs').createPreviewServer({dataDir,fetchImpl:async()=>{throw Error('Must not call a provider');},voiceFactory:options=>{voice=options;return{status:()=>({configured:false,profile:{}}),stop(){},hangup:async()=>({ok:true})};}});
  app.server.listen(0,'127.0.0.1');await once(app.server,'listening');t.after(async()=>{await app.workspace.close();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));await app.workspace.flush();});
  const url='http://127.0.0.1:'+app.server.address().port,headers={'x-workspace-token':app.workspace.token,'Content-Type':'application/json'};
  const response=await fetch(url+'/api/chat',{method:'POST',headers,body:JSON.stringify({message:'Set a reminder for 5 minutes.'})});assert.equal(response.status,200);const chat=await response.json();assert.match(chat.message.content,/Reminder set in 5 minutes/);
  const spoken=await voice.complete([{role:'user',content:'Remind me to drink water in five minutes'}]);assert.match(spoken.content,/Reminder set in 5 minutes/);
  const status=await(await fetch(url+'/api/features/status',{headers})).json();assert.equal(status.runs.length,0);const reminders=await(await fetch(url+'/api/features/reminders',{headers})).json();assert.equal(reminders.items.length,2);
});

test('model reminder tools save once and keep the saved confirmation if the following model answer fails',async t=>{
  const f=await fixture(t);let calls=0,started=0;
  const router=createSmartRouter({reminders:f.service,getSettings:()=>({enabled:true,workspacePath:'C:/fixture'}),startTask:()=>{started++;},gemini:{complete:async(messages,options)=>{calls++;assert.ok(options.tools.some(tool=>tool.function.name==='create_reminder'));assert.match(options.systemPrompt,/Asia\/Karachi/);if(calls>1)throw Error('Provider lost connection');return{message:{role:'assistant',tool_calls:[{id:'one',type:'function',function:{name:'create_reminder',arguments:JSON.stringify({text:'Water',afterSeconds:300})}},{id:'two',type:'function',function:{name:'create_reminder',arguments:JSON.stringify({text:'Water',afterSeconds:300})}}]}};}}});t.after(()=>router.close());
  const answer=await router.answer([{role:'user',content:'پانچ منٹ بعد پانی یاد دلانا'}]);assert.match(answer.content,/Reminder set in 5 minutes/);assert.equal(f.service.list().items.length,1);assert.equal(started,0);
});
