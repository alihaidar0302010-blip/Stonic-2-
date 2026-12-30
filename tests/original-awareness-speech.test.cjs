'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../frontend/original-awareness-speech.js'),'utf8');
const flush=async()=>{await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));};
function fixture(){
 const target=new EventTarget(),intervals=new Map(),calls=[],spoken=[];let phase='idle',origin=null,stops=0,resolveSpeech,clock=1800000000000,locked=false,voiceEnabled=true;
 class CustomEvent extends Event{constructor(name,{detail}={}){super(name);this.detail=detail;}}
 const emit=(type,detail)=>target.dispatchEvent(new CustomEvent(type,{detail}));
 const settings={awareness:true,proactive:true,shareDesktopContext:true},status={enabled:true,running:true,reason:'rest'},live={active:false,phase:'idle'};
 let api=async route=>route==='features/status'?{settings,lock:{locked}}:{...status};
 const speaker={status:()=>({phase,source:origin,enabled:voiceEnabled}),speak(text,options){
  phase='idle';origin=null;emit('stonic-chat-speech',{});phase='preparing';origin=options.source;emit('stonic-chat-speech',{});spoken.push({text,options});
  return new Promise(resolve=>resolveSpeech=resolve);
 },stop(){stops++;phase='idle';origin=null;resolveSpeech?.();resolveSpeech=null;emit('stonic-chat-speech',{});}};
 const context={window:null,workspace:{api:route=>{calls.push(route);return api(route);}},document:{querySelector:()=>locked?{}:null},Date:class extends Date{static now(){return clock;}},
  addEventListener:target.addEventListener.bind(target),setInterval:fn=>{const id={};intervals.set(id,fn);return id;},clearInterval:id=>intervals.delete(id)};
 context.window={stonicChatSpeech:speaker,stonicLiveVoice:{status:()=>live}};vm.runInNewContext(source,context);
 const suggestion=(data={})=>emit('stonic-feature-event',{type:'awareness.suggestion',data:{text:'Take a short break.',source:'gemini',speak:true,at:clock,...data}});
 return{settings,status,live,spoken,calls,speaker,suggestion,emit,intervals,stops:()=>stops,advance:ms=>clock+=ms,locked:v=>locked=v,voiceEnabled:value=>voiceEnabled=value,api:fn=>api=fn,phase:value=>phase=value,origin:value=>origin=value,finish(){phase='idle';origin=null;resolveSpeech?.();resolveSpeech=null;},monitor:async()=>{for(const fn of [...intervals.values()])fn();await flush();}};
}

test('fresh opted-in proactive text uses the same owned speaker after saved settings and local status checks',async()=>{
 const f=fixture();f.suggestion();await flush();assert.deepEqual(f.calls,['features/status','features/awareness/status']);assert.equal(f.spoken.length,1);
 assert.equal(f.spoken[0].text,'Take a short break.');assert.equal(f.spoken[0].options.source,'awareness');assert.equal(f.spoken[0].options.automatic,true);
 assert.equal(f.intervals.size,1,'speaker startup idle event must not cancel its own monitor');f.status.reason='voice';await f.monitor();assert.equal(f.stops(),0,'own preparation is not a competing conversation');f.finish();await flush();assert.equal(f.intervals.size,0);
});

test('missing permissions, locks and every quiet local sense discard suggestions before audio',async()=>{
 for(const reason of ['off','locked','call','watching','away','private','voice','stale','local','paused','no_key']){const f=fixture();f.status.reason=reason;f.suggestion();await flush();assert.equal(f.spoken.length,0,reason);}
 for(const flag of ['awareness','proactive','shareDesktopContext']){const f=fixture();f.settings[flag]=false;f.suggestion();await flush();assert.equal(f.spoken.length,0,flag);}
 const f=fixture();f.locked(true);f.suggestion();await flush();assert.equal(f.calls.length,0);
});

test('active calls, chat work, disabled speech and competing audio do not queue stale Awareness speech',async()=>{
 for(const phase of ['preparing','speaking','ready']){const f=fixture();f.phase(phase);f.origin('chat');f.suggestion();await flush();assert.equal(f.spoken.length,0);assert.equal(f.calls.length,0);}
 const call=fixture();call.live.active=true;call.suggestion();await flush();assert.equal(call.spoken.length,0);
 const chat=fixture();chat.emit('stonic-chat-start');chat.suggestion();await flush();assert.equal(chat.calls.length,0);
 const disabled=fixture();disabled.voiceEnabled(false);disabled.suggestion();await flush();assert.equal(disabled.calls.length,0);
 const old=fixture();old.suggestion({at:1800000000000-10001});await flush();assert.equal(old.calls.length,0);
});

test('consent changes while validation is pending discard the late result',async()=>{
 const f=fixture();let release;f.api(async route=>route==='features/status'?{settings:f.settings,lock:{locked:false}}:new Promise(resolve=>release=resolve));
 f.suggestion();await flush();f.emit('stonic-feature-event',{type:'awareness.status',data:{enabled:false,running:false,reason:'off'}});release({enabled:true,running:true,reason:'rest'});await flush();assert.equal(f.spoken.length,0);
});

test('new calls, typed chat, user speech, lock and revoked Awareness cancel only its own pending speech',async()=>{
 for(const [type,detail] of [['stonic-chat-start',{}],['stonic-user-speaking',{speaking:true}],['stonic-voice',{active:true}],['stonic-feature-event',{type:'lock.changed',data:{status:{locked:true}}}],['stonic-feature-event',{type:'awareness.status',data:{enabled:false,running:false,reason:'off'}}]]){
  const f=fixture();f.suggestion();await flush();assert.equal(f.spoken.length,1);f.emit(type,detail);await flush();assert.equal(f.stops(),1,type);assert.equal(f.intervals.size,0);
 }
 const replacement=fixture();replacement.suggestion();await flush();replacement.origin('chat');replacement.emit('stonic-chat-speech');assert.equal(replacement.stops(),0,'a replacement chat reply owns its own audio');replacement.finish();await flush();
});

test('the playback monitor rechecks live status and cancels on a quiet reason or unavailable backend',async()=>{
 for(const reason of ['call','watching','private','stale','local','locked']){const f=fixture();f.suggestion();await flush();f.status.reason=reason;await f.monitor();assert.equal(f.stops(),1,reason);}
 const disconnected=fixture();disconnected.suggestion();await flush();disconnected.api(async()=>{throw Error('Disconnected');});await disconnected.monitor();assert.equal(disconnected.stops(),1);
 const blockedPlayback=fixture();blockedPlayback.suggestion();await flush();blockedPlayback.phase('ready');await blockedPlayback.monitor();assert.equal(blockedPlayback.stops(),1,'autoplay blocking must not leave a stale suggestion waiting for Play');
});

test('duplicate, expired and non-speech events never create a backlog',async()=>{
 const f=fixture();f.suggestion({speak:false});f.suggestion({source:'other'});await flush();assert.equal(f.spoken.length,0);
 f.suggestion();f.suggestion();await flush();assert.equal(f.spoken.length,1);f.finish();await flush();f.suggestion();await flush();assert.equal(f.spoken.length,1);
});
