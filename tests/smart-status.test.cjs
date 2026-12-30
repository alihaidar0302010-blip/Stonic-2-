const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../frontend/smart-status.js'),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function harness(history=[]){
  const nodes=new Map(),events=new Map(),timers=new Map(),spoken=[],opened=[];let now=1000,id=0;
  class Element{constructor(){this.children=[];}set id(v){this._id=v;nodes.set('#'+v,this);}get id(){return this._id;}append(...children){for(const child of children){child.parent=this;this.children.push(child);}}prepend(child){child.parent=this;this.children.unshift(child);}after(child){child.parent=this.parent;}get lastElementChild(){return this.children.at(-1);}remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}}
  nodes.set('#agent-view',new Element());nodes.set('#chat-speech-controls',new Element());
  const settings={smart:{enabled:true,announcements:history}},speech={phase:'idle',enabled:true},call={active:false,phase:'idle'};
  const emit=(type,detail)=>{for(const fn of events.get(type)||[])fn({detail});};
  class Clock extends Date{static now(){return now;}}
  const scope={Date:Clock,CustomEvent,setTimeout:(fn,delay)=>{timers.set(++id,{fn,at:now+delay});return id;},clearTimeout:id=>timers.delete(id),document:{querySelector:s=>nodes.get(s),querySelectorAll:()=>[],createElement:()=>new Element()},addEventListener:(type,fn)=>events.set(type,[...(events.get(type)||[]),fn]),dispatchEvent:e=>emit(e.type,e.detail),workspace:{state:()=>({settings}),api:async()=>settings.smart},stonicChatSpeech:{status:()=>speech,speak:async text=>spoken.push(text)},stonicLiveVoice:{status:()=>call},stonicFeatures:{open:name=>opened.push(name)}};scope.window=scope;vm.runInNewContext(source,scope);
  return{nodes,emit,spoken,opened,speech,call,async advance(ms){now+=ms;for(const [key,t]of [...timers])if(t.at<=now){timers.delete(key);t.fn();}await flush();}};
}
const update=(status='awaiting_approval',text='The task needs your review.')=>({runId:'fixture-run',status,text});
test('progress reload is visible without replaying old speech; duplicate live announcements speak once',async()=>{
  const h=harness([update()]);await flush();assert.equal(h.nodes.get('#smart-progress').children.length,1);await h.advance(2000);assert.deepEqual(h.spoken,[]);
  h.emit('stonic-assistant-announcement',update('done','The task is ready to review.'));h.emit('stonic-assistant-announcement',update('done','The task is ready to review.'));await h.advance(1000);assert.deepEqual(h.spoken,['The task is ready to review.']);assert.equal(h.nodes.get('#smart-progress').children.length,2);
  h.nodes.get('#smart-progress').children[0].children[1].onclick();assert.deepEqual(h.opened,['agents']);
});
test('ordinary answer preparation and playback hold progress speech, and mute leaves the visible update',async()=>{
  const h=harness();await flush();h.speech.phase='speaking';h.emit('stonic-chat-start');h.emit('stonic-assistant-announcement',update());await h.advance(1000);assert.equal(h.spoken.length,0);
  h.speech.phase='idle';h.emit('stonic-chat-finished');await h.advance(1000);assert.equal(h.spoken.length,1);
  h.speech.enabled=false;h.emit('stonic-assistant-announcement',update('done','Done.'));await h.advance(1000);assert.equal(h.spoken.length,1);assert.equal(h.nodes.get('#smart-progress').children.length,2);
});
test('live conversation and actual user speech hold announcements until a quiet listening interval',async()=>{
  const h=harness();await flush();h.call.active=true;h.call.phase='thinking';h.emit('stonic-assistant-announcement',update());await h.advance(1000);assert.equal(h.spoken.length,0);
  h.call.phase='listening';h.emit('stonic-user-speaking',{speaking:true});await h.advance(1000);assert.equal(h.spoken.length,0);h.emit('stonic-user-speaking',{speaking:false});await h.advance(1000);assert.equal(h.spoken.length,1);
});
test('queued changes coalesce to the latest real state for a run while chat is busy',async()=>{
  const h=harness();await flush();h.emit('stonic-chat-start');h.emit('stonic-assistant-announcement',update());h.emit('stonic-assistant-announcement',update('error','The task hit an error.'));h.emit('stonic-chat-finished');await h.advance(1000);assert.deepEqual(h.spoken,['The task hit an error.']);
});
