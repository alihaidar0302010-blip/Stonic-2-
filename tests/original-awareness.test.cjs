'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createOriginalAwareness,normalizeNativeSnapshot,callApp}=require('../backend/original-awareness.cjs');
const {createOriginalAwareness:createDesktopAwareness}=require('../desktop/original-awareness.cjs');
const {createAwarenessHistory}=require('../backend/restoration.cjs');

function fixture(overrides={}){
 let time=1800000000000,requests=0,budget=0,voiceBusy=false;
 const settings={awareness:true,shareDesktopContext:true,proactive:true,geminiModel:'fixture-gemini'},events=[];
 const senses={running:true,focusWatcher:true,idleSeconds:0,active:{app:'Code',title:'fixture project'}};
 const controller=createOriginalAwareness({getSettings:()=>settings,providerStatus:()=>({configured:true,model:'fixture-gemini'}),
  complete:async()=>{requests++;return{content:'Take a short break.'};},consumeBudget:()=>{budget++;return true;},
  isVoiceBusy:()=>voiceBusy,emit:(type,data)=>events.push({type,data}),now:()=>time,cooldownMs:1000,...overrides});
 const ingest=(extra={})=>controller.ingest({originalSnapshot:{...senses,...extra}});
 return{controller,settings,events,ingest,senses,advance:ms=>time+=ms,requests:()=>requests,budget:()=>budget,setVoice:busy=>voiceBusy=busy,now:()=>time};
}

test('disabled awareness starts no provider work, exposes no focus and consumes no budget',async()=>{
 const f=fixture();f.settings.awareness=false;assert.equal(f.ingest(),null);await f.controller.tick();
 assert.equal(f.controller.status().tone,'off');assert.equal(f.controller.snapshot().active,null);assert.equal(f.requests(),0);assert.equal(f.budget(),0);
});

test('original call metadata detects meeting apps while excluding own app and noncall recording',()=>{
 assert.equal(callApp('Stonic AI.exe|OBS.exe'),null);assert.equal(callApp('electron.exe|Zoom.exe'),'Zoom');
 assert.equal(callApp('Chrome.exe'),'Chrome');assert.equal(callApp('OBS.exe'),null);
 const sample=normalizeNativeSnapshot({app:'chrome',title:'Bank — Incognito',mic:'Zoom.exe',display:true,idleSeconds:600});
 assert.equal(sample.active.title,'(private)');assert.equal(sample.active.private,true);assert.equal(sample.micInCallBy,'Zoom');assert.equal(sample.watching,true);assert.equal(sample.away,false);
});

test('app/private/idle/call/video/voice gates remain quiet without spending a provider request',async()=>{
 for(const [input,reason] of [[{locked:true},'locked'],[{micInCallBy:'Teams.exe'},'call'],[{screenAwake:true,idleSeconds:900},'watching'],[{idleSeconds:300},'away'],[{active:{app:'1password.exe',title:'vault'}},'private'],[{voice:{active:true,phase:'listening'}},'voice'],[{voice:{active:false,phase:'preparing'}},'voice']]){
  const f=fixture();f.ingest(input);await f.controller.tick();assert.equal(f.controller.status().reason,reason);assert.equal(f.requests(),0);assert.equal(f.budget(),0);
 }
});

test('context sharing, proactive permission, Gemini key and fresh local signals are all required',async()=>{
 for(const flag of ['shareDesktopContext','proactive']){const f=fixture();f.settings[flag]=false;f.ingest();await f.controller.tick();assert.equal(f.requests(),0);}
 const missing=fixture({providerStatus:()=>({configured:false})});missing.ingest();await missing.controller.tick();assert.equal(missing.controller.status().reason,'no_key');assert.equal(missing.requests(),0);
 const stale=fixture();stale.ingest();stale.advance(45001);await stale.controller.tick();assert.equal(stale.controller.status().reason,'stale');assert.equal(stale.requests(),0);
});

test('fresh permitted Gemini suggestions permit guarded speech, bounded by cooldown and explicit budget',async()=>{
 const f=fixture();f.ingest();await f.controller.tick();await f.controller.tick();assert.equal(f.requests(),1);assert.equal(f.budget(),1);
 const suggestion=f.events.find(e=>e.type==='awareness.suggestion');assert.equal(suggestion.data.speak,true);assert.equal(suggestion.data.source,'gemini');assert.equal(suggestion.data.at,f.now());
 assert.equal(f.controller.status().tone,'hold');f.advance(1001);f.ingest();await f.controller.tick();assert.equal(f.requests(),2);
 let called=0;const capped=fixture({consumeBudget:()=>false,complete:async()=>{called++;}});capped.ingest();await capped.controller.tick();assert.equal(called,0);assert.equal(capped.controller.status().reason,'budget');
});

test('Gemini SILENT preserves quiet and does not emit a notification suggestion',async()=>{
 const f=fixture({complete:async()=>({content:'SILENT'})});f.ingest();await f.controller.tick();assert.equal(f.events.filter(e=>e.type==='awareness.suggestion').length,0);
});

test('a call starting during Gemini work cancels and discards the late answer',async()=>{
 let release,signal,requests=0;const f=fixture({complete:async(_messages,options)=>{requests++;signal=options.signal;return new Promise(resolve=>release=resolve);}});
 f.ingest();const running=f.controller.tick();await Promise.resolve();await f.controller.tick();assert.equal(requests,1);
 f.ingest({micInCallBy:'Zoom'});assert.equal(signal.aborted,true);release({content:'Late answer'});await running;
 assert.equal(f.events.filter(e=>e.type==='awareness.suggestion').length,0);assert.equal(f.controller.status().label,'Quiet while you are on a call');
});

test('revoking context permission or turning awareness off discards in-flight model output',async()=>{
 for(const key of ['shareDesktopContext','proactive','awareness']){
  let release;const f=fixture({complete:async()=>new Promise(resolve=>release=resolve)});f.ingest();const running=f.controller.tick();await Promise.resolve();
  f.settings[key]=false;f.controller.settingsChanged();release({content:'Do not show this'});await running;
  assert.equal(f.events.filter(e=>e.type==='awareness.suggestion').length,0);
 }
});

test('provider failure status does not expose keys or raw errors and waits before retrying',async()=>{
 let requests=0;const f=fixture({complete:async()=>{requests++;throw Error('AIza_FAKE_SECRET fixture error');}});f.ingest();await f.controller.tick();await f.controller.tick();
 assert.equal(requests,1);assert.equal(f.controller.status().tone,'issue');assert.ok(!JSON.stringify(f.events).includes('AIza_FAKE_SECRET'));
});

test('original diary import is bounded, redacts private titles, preserves older entries and survives clearing',async()=>{
 let time=1800000000000;const state={settings:{awareness:true},awarenessTimeline:[{t:time-100000,kind:'app',app:'Code',title:'older fixture'}]};
 const history=createAwarenessHistory({state,save:async()=>{},now:()=>time});
 await history.record({originalSnapshot:{running:true,idleSeconds:900,screenAwake:true,entries:[{t:time-5000,kind:'app',app:'chrome',title:'Bank — Incognito'},{t:time-3000,kind:'nonsense',title:'bad'}]}});
 assert.equal(history.read().items.length,2);assert.equal(history.read().items.filter(e=>e.kind==='away').length,0);assert.ok(!JSON.stringify(state).includes('Bank'));
 await history.clear();time+=10000;await history.record({originalSnapshot:{entries:[{t:time-12000,kind:'app',app:'Code',title:'old watcher entry'}]}});assert.equal(history.read().items.length,0);
 await history.record({originalSnapshot:{entries:[{t:time,kind:'app',app:'Code',title:'new fixture'}]}});assert.equal(history.read().items.length,1);
});

test('video-aware legacy diary never marks a movie as away/back',async()=>{
 let time=1800000000000;const state={settings:{awareness:true}},history=createAwarenessHistory({state,save:async()=>{},now:()=>time});
 await history.record({app:'Video',title:'fixture movie',display:true,idleSeconds:500});time+=10000;await history.record({app:'Video',title:'fixture movie',display:true,idleSeconds:0});
 assert.equal(history.read().items.filter(e=>['away','back'].includes(e.kind)).length,0);
});

function fakeDesktop(sendContext=async()=>{}){
 let loaded=0,instance,starts=0,stops=0,snapshots=0;
 class Manager{
  constructor(){instance=this;this.running=false;this.timeline={toJSON:()=>[{t:Date.now()-10,kind:'app',app:'chrome',title:'Private document — Incognito'}]};}
  setWindow(win){this.win=win;}configure({enabled}){this.running=enabled;enabled?starts++:stops++;return this.status();}
  status(){return{ok:true,running:this.running,focusWatcher:this.running};}
  snapshot(){snapshots++;return{running:this.running,active:{app:'chrome',title:'Secret — Incognito'},idleSeconds:600,focusWatcher:true};}
  stop(){this.running=false;stops++;}killWatcherSync(){}
  event(value){this.win.webContents.send('awareness:event',value);}
 }
 const controller=createDesktopAwareness({root:'unused fixture path',userDataDir:'unused fixture path',sendContext,loadManager:()=>{loaded++;return Manager;}});
 return{controller,loaded:()=>loaded,manager:()=>instance,starts:()=>starts,stops:()=>stops,snapshots:()=>snapshots};
}

test('desktop adapter loads the preserved manager only after opt-in and stops it on disable/close',async()=>{
 const sent=[],f=fakeDesktop(async value=>sent.push(value));assert.equal(f.controller.status().running,false);f.controller.configure({enabled:false});f.controller.snapshot();assert.equal(f.loaded(),0);assert.equal(f.snapshots(),0);
 f.controller.configure({enabled:true});f.controller.configure({enabled:true});await Promise.resolve();assert.equal(f.loaded(),1);assert.equal(f.starts(),1);
 f.manager().event({type:'tick',screenAwake:true});await Promise.resolve();await Promise.resolve();
 assert.equal(f.controller.snapshot().watching,true);assert.ok(sent.length>0);assert.ok(!JSON.stringify(sent).includes('Secret'));assert.ok(!JSON.stringify(sent).includes('Private document'));
 f.controller.configure({enabled:false});const snapshots=f.snapshots();f.controller.snapshot();assert.equal(f.snapshots(),snapshots);assert.equal(f.stops(),1);await f.controller.close();
});

test('desktop network queue coalesces ticks, carries voice quiet metadata and drops pending capture on close',async()=>{
 let release;const sent=[],f=fakeDesktop(async value=>{sent.push(value);await new Promise(resolve=>release=resolve);});f.controller.configure(true);
 for(let i=0;i<20;i++)f.manager().event({type:'tick',screenAwake:true});f.controller.setVoiceState({active:true,phase:'listening',audio:'MUST NOT LEAVE'});
 assert.equal(sent.length,1);release();await new Promise(resolve=>setImmediate(resolve));assert.equal(sent.length,2);assert.equal(sent[1].originalSnapshot.voice.active,true);assert.ok(!JSON.stringify(sent).includes('MUST NOT LEAVE'));
 const closing=f.controller.close();release();await closing;assert.equal(f.controller.status().running,false);
});
