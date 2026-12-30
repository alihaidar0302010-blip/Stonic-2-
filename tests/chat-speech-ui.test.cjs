const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../frontend/chat-speech.js'),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const wav=text=>({mime:'audio/wav',audio:Buffer.from(text).toString('base64')});

function harness({autoSpeak=true,live=false,blockOnce=false}={}){
  const listeners=new Map(),elements=[],calls=[],audios=[],played=[],revoked=[],urls=new Map(),nodes=[],frames=new Map(),toasts=[],events=[];
  let nextId=0,apiImpl,playImpl,interrupts=0,micRequests=0,contexts=0;
  const state={settings:{autoSpeak,elevenLabsEnabled:false}},liveState={active:live,phase:live?'listening':'idle'};
  function element(tag){const node={tag,children:[],attributes:{},hidden:false,textContent:'',setAttribute(name,value){this.attributes[name]=value;},append(...children){this.children.push(...children);},after(value){this.afterNode=value;}};elements.push(node);return node;}
  const tabs=element('tabs');
  function mediaNode(){const node={disconnected:false,connect(){},disconnect(){this.disconnected=true;},fftSize:512,getFloatTimeDomainData(values){values.fill(.04);}};nodes.push(node);return node;}
  class AudioContext{constructor(){contexts++;this.state='running';this.destination={};}async resume(){this.state='running';}createMediaElementSource(){return mediaNode();}createAnalyser(){return mediaNode();}async close(){this.state='closed';}}
  class Audio{
    constructor(url){this.url=url;this.text=urls.get(url).parts.map(part=>Buffer.from(part)).map(b=>b.toString()).join('');this.paused=true;this.ended=false;this.plays=0;this.loads=0;audios.push(this);}
    async play(){this.plays++;if(playImpl)return playImpl(this);if(blockOnce){blockOnce=false;throw Object.assign(new Error('User gesture required'),{name:'NotAllowedError'});}this.paused=false;played.push(this.text);}
    pause(){this.paused=true;}
    removeAttribute(name){if(name==='src')this.removed=true;}
    load(){this.loads++;}
    end(){this.ended=true;this.paused=true;this.onended?.();}
  }
  const scope={
    AbortController,Float32Array,Uint8Array,Promise,Audio,AudioContext,atob:value=>Buffer.from(value,'base64').toString('binary'),
    Blob:class{constructor(parts,options){this.parts=parts;this.type=options.type;}},
    URL:{createObjectURL:blob=>{const url='blob:fixture-'+(++nextId);urls.set(url,blob);return url;},revokeObjectURL:url=>{revoked.push(url);urls.delete(url);}},
    requestAnimationFrame:fn=>{frames.set(++nextId,fn);return nextId;},cancelAnimationFrame:id=>frames.delete(id),
    document:{querySelector:selector=>selector==='.right-tabs'?tabs:null,createElement:element},
    CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},
    addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},
    dispatchEvent(event){events.push(event);for(const fn of listeners.get(event.type)||[])fn(event);return true;},
    navigator:{mediaDevices:{getUserMedia(){micRequests++;throw new Error('Chat playback must never open a microphone');}}},
    speechSynthesis:{speak(){throw new Error('Chat playback must use original Stonic voice');}},
    stonicAudio:{level:0,speaking:false,listening:false,phase:'idle'},
    stonicLiveVoice:{status:()=>liveState,interrupt:()=>interrupts++},
    workspace:{state:()=>state,toast:text=>toasts.push(text),api:async(route,options)=>{
      calls.push({route,options});const override=apiImpl?.(route,options);if(override!==undefined)return override;
      if(route==='settings')return{settings:{...state.settings,...options.body}};
      return wav(options.body.text);
    }},
  };
  scope.window=scope;vm.runInNewContext(source,scope,{filename:'frontend/chat-speech.js'});
  return{
    voice:scope.stonicChatSpeech,state,liveState,scope,calls,audios,played,revoked,urls,nodes,frames,toasts,events,
    api:fn=>{apiImpl=fn;},play:fn=>{playImpl=fn;},
    get micRequests(){return micRequests;},get interrupts(){return interrupts;},get contexts(){return contexts;},
    requests:()=>calls.filter(call=>call.route==='features/voice/original/speak'),
    elevenRequests:()=>calls.filter(call=>call.route==='features/voice/elevenlabs/speak'),
    button:text=>elements.find(node=>node.tag==='button'&&node.textContent===text),
    emit:(type,detail)=>scope.dispatchEvent(new scope.CustomEvent(type,{detail})),
    sample(){for(const[key,fn]of [...frames]){frames.delete(key);fn(80);}},
    async finish(pending){
      for(let i=0;i<200&&['preparing','speaking','ready'].includes(scope.stonicChatSpeech.status().phase);i++){
        await flush();const audio=audios.find(item=>!item.paused&&!item.ended);if(audio)audio.end();else if(scope.stonicChatSpeech.status().phase==='ready')await scope.stonicChatSpeech.play();
      }
      await pending;assert.equal(scope.stonicChatSpeech.status().phase,'idle');
    },
  };
}

test('a long reply plays its entire tail in order with small first chunk and one chunk prefetched',async()=>{
  const h=harness(),text=Array.from({length:2300},(_,i)=>'word'+i).join(' ')+' THE FINAL ANSWER TAIL.';
  const speaking=h.voice.speak(text,{automatic:true});await flush();
  assert.equal(h.voice.status().phase,'speaking');assert.equal(h.requests().length,2,'Only current and one following chunk may be synthesized');
  assert.ok(h.requests()[0].options.body.text.length>=200&&h.requests()[0].options.body.text.length<=240);
  assert.ok(h.requests()[1].options.body.text.length>=1400&&h.requests()[1].options.body.text.length<=1560);
  assert.equal(h.audios.length,1);await flush();assert.equal(h.requests().length,2,'A third synthesis waits until the second chunk is played');
  await h.finish(speaking);
  assert.equal(h.played.join(''),text);assert.equal(h.requests().map(call=>call.options.body.text).join(''),text);assert.ok(h.played.at(-1).endsWith('THE FINAL ANSWER TAIL.'));
  assert.equal(new Set(h.requests().map(call=>call.options.signal)).size,1);assert.ok(h.requests().slice(1).every(call=>call.options.body.text.length<=1560));
  assert.equal(h.revoked.length,h.audios.length);assert.equal(h.urls.size,0);assert.ok(h.nodes.every(node=>node.disconnected));assert.equal(h.frames.size,0);assert.equal(h.micRequests,0);
});

test('ElevenLabs can speak typed replies independently while accepting streamed MP3 audio',async()=>{
  const h=harness();h.state.settings.elevenLabsEnabled=true;h.api(route=>route==='features/voice/elevenlabs/speak'?{mime:'audio/mpeg',audio:Buffer.from('ElevenLabs reply').toString('base64')}:undefined);
  const speaking=h.voice.speak('ElevenLabs reply');await flush();assert.equal(h.elevenRequests().length,1);assert.equal(h.requests().length,0);await h.finish(speaking);assert.equal(h.played.join(''),'ElevenLabs reply');
});

test('a live Stonic call keeps its original live speaker when ElevenLabs chat speech is enabled',async()=>{
  const h=harness({live:true});h.state.settings.elevenLabsEnabled=true;h.api(route=>route==='features/voice/original/speak'?Promise.resolve({deliveredLive:true}):undefined);const speaking=h.voice.speak('Answer inside the live call',{automatic:true});await flush();assert.equal(h.requests().length,1);assert.equal(h.elevenRequests().length,0);await speaking;assert.equal(h.liveState.active,true);
});

test('automatic replies respect mute while manual Read aloud still uses the original speaker',async()=>{
  const h=harness({autoSpeak:false});await h.voice.speak('Muted automatic reply',{automatic:true});h.emit('stonic-chat-answer',{text:'Also muted'});await flush();assert.equal(h.requests().length,0);
  const manual=h.voice.speak('A manually selected reply');await flush();assert.equal(h.requests().length,1);assert.equal(h.voice.status().enabled,false);await h.finish(manual);assert.equal(h.played.join(''),'A manually selected reply');
});

test('Stop aborts synthesis and settles the reply even when a late response ignores cancellation',async()=>{
  const h=harness(),late=deferred();h.api(route=>route.includes('/speak')?late.promise:undefined);const speaking=h.voice.speak('Waiting for voice');await flush();
  const signal=h.requests()[0].options.signal;h.voice.stop();await speaking;assert.equal(signal.aborted,true);assert.equal(h.voice.status().phase,'idle');
  late.resolve(wav('Stale voice'));await flush();assert.equal(h.audios.length,0);assert.equal(h.toasts.length,0);
});

test('Stop releases playing audio and aborts its one prefetched chunk without stale events restarting speech',async()=>{
  const h=harness(),later=deferred();let count=0;h.api((route,options)=>route.includes('/speak')&&++count===2?later.promise:undefined);
  const speaking=h.voice.speak(('A longer answer needs more than one chunk. ').repeat(130));await flush();const audio=h.audios[0],ended=audio.onended,failed=audio.onerror;
  h.voice.stop();await speaking;assert.ok(h.requests().every(call=>call.options.signal.aborted));assert.equal(audio.paused,true);assert.equal(audio.removed,true);assert.equal(audio.loads,1);assert.equal(h.urls.size,0);
  later.reject(new Error('Stale prefetched failure'));ended();failed();await flush();assert.equal(h.voice.status().phase,'idle');assert.equal(h.toasts.length,0);assert.equal(h.audios.length,1);
});

test('a replacement reply cancels old playback and ignores old end and error handlers',async()=>{
  const h=harness(),first=h.voice.speak('Old answer');await flush();const old=h.audios[0],ended=old.onended,failed=old.onerror;
  const replacement=h.voice.speak('New answer');await first;await flush();ended();failed();await flush();
  assert.equal(h.voice.status().phase,'speaking');assert.equal(h.audios[1].paused,false);assert.equal(h.requests()[0].options.signal.aborted,true);assert.equal(h.toasts.length,0);await h.finish(replacement);
});

test('blocked autoplay retains the same audio and Play reply retries without another synthesis',async()=>{
  const h=harness({blockOnce:true}),speaking=h.voice.speak('A reply waiting for Play');await flush();
  assert.equal(h.voice.status().phase,'ready');assert.equal(h.button('Play reply').hidden,false);assert.equal(h.audios.length,1);assert.equal(h.requests().length,1);const audio=h.audios[0],url=audio.url;
  await h.button('Play reply').onclick();await flush();assert.equal(h.voice.status().phase,'speaking');assert.equal(h.audios[0],audio);assert.equal(audio.url,url);assert.equal(audio.plays,2);assert.equal(h.requests().length,1);assert.equal(h.revoked.length,0);
  audio.end();await speaking;assert.equal(h.revoked.length,1);assert.equal(h.voice.status().phase,'idle');
});

test('Stop cancels audio waiting behind the Play reply button',async()=>{
  const h=harness({blockOnce:true}),speaking=h.voice.speak('Blocked speech');await flush();h.voice.stop();await speaking;
  assert.equal(h.voice.status().phase,'idle');assert.equal(h.button('Play reply').hidden,true);await h.voice.play();assert.equal(h.audios[0].plays,1);assert.equal(h.urls.size,0);
});

test('starting a live call cancels standalone playback without interrupting or hanging up that call',async()=>{
  const h=harness(),speaking=h.voice.speak('Local answer');await flush();h.liveState.active=true;h.liveState.phase='listening';h.emit('stonic-voice',{active:true,phase:'listening'});await speaking;
  assert.equal(h.audios[0].paused,true);assert.equal(h.voice.status().phase,'idle');assert.equal(h.liveState.active,true);assert.equal(h.interrupts,0);assert.equal(h.micRequests,0);
});

test('a live call receives the full answer once and creates no local audio, including during live phase events',async()=>{
  const h=harness({live:true}),delivered=deferred(),text=('Full live reply. ').repeat(800);h.api(route=>route.includes('/speak')?delivered.promise:undefined);
  const speaking=h.voice.speak(text,{automatic:true});await flush();h.emit('stonic-voice',{active:true,phase:'speaking'});
  assert.equal(h.requests().length,1);assert.equal(h.requests()[0].options.body.text,text.trim());assert.equal(h.requests()[0].options.signal.aborted,false);
  delivered.resolve({deliveredLive:true});await speaking;assert.equal(h.voice.status().phase,'idle');assert.equal(h.audios.length,0);assert.equal(h.contexts,0);assert.equal(h.micRequests,0);assert.equal(h.liveState.active,true);assert.equal(h.interrupts,0);
  assert.equal(h.button('Stop voice').hidden,false);h.voice.stop();assert.equal(h.interrupts,1);assert.equal(h.liveState.active,true);
});

test('muting stops an active live reply through interruption and persists the off preference',async()=>{
  const h=harness({live:true});h.api(route=>route.includes('/speak')?Promise.resolve({deliveredLive:true}):undefined);await h.voice.speak('Live reply',{automatic:true});await h.voice.setEnabled(false);
  assert.equal(h.voice.status().enabled,false);assert.equal(h.interrupts,1);assert.equal(h.liveState.active,true);await h.voice.speak('Muted',{automatic:true});assert.equal(h.requests().length,1);
});

test('avatar speech and preparation phases never indicate microphone recording',async()=>{
  const h=harness(),first=deferred();h.api(route=>route.includes('/speak')?first.promise:undefined);const speaking=h.voice.speak('Avatar reply');await flush();
  assert.equal(h.scope.stonicAudio.phase,'thinking');assert.equal(h.scope.stonicAudio.listening,false);first.resolve(wav('Avatar reply'));await flush();h.sample();
  assert.equal(h.scope.stonicAudio.phase,'speaking');assert.equal(h.scope.stonicAudio.speaking,true);assert.equal(h.scope.stonicAudio.listening,false);assert.ok(h.scope.stonicAudio.level>0);assert.ok(h.scope.stonicAudio.aiAnalyser);
  h.audios[0].end();await speaking;assert.equal(h.scope.stonicAudio.phase,'idle');assert.equal(h.scope.stonicAudio.speaking,false);assert.equal(h.scope.stonicAudio.level,0);assert.equal(h.scope.stonicAudio.aiAnalyser,null);assert.equal(h.micRequests,0);
});

test('a complete short first sentence starts voice before the rest, preserving every character',async()=>{
  const h=harness(),first='Here is a clear first sentence that can reach the original speaker quickly. ',text=(first+'The detailed explanation follows. '.repeat(80)).trimEnd(),pending=h.voice.speak(text);
  await flush();assert.equal(h.requests()[0].options.body.text,first);assert.equal(h.requests().length,2);
  await h.finish(pending);assert.equal(h.played.join(''),text);
});

test('voice setup failures expose the setup action and do not hide the written answer behind a pending playback',async()=>{
  const h=harness();h.api(()=>Promise.reject(Object.assign(new Error('Connect original voice'),{code:'original_voice_setup_required'})));await h.voice.speak('Written answer stays available');
  assert.equal(h.voice.status().phase,'error');assert.equal(h.button('Voice setup').hidden,false);assert.equal(h.audios.length,0);assert.equal(h.toasts[0],'Connect original voice');
  assert.equal(h.voice.status().message,'Connect original voice');
  h.voice.stop();assert.equal(h.voice.status().message,'');
});

test('typed chat follows an explicitly selected Hermes speech engine',async()=>{
  const h=harness();h.state.settings.speechEngine='hermes';const pending=h.voice.speak('Selected Hermes voice');await flush();
  assert.equal(h.calls[0].route,'features/voice/speak');await h.finish(pending);
});


test('locking cancels active speech and prefetch, and blocks speech while locked',async()=>{
 const h=harness(),speaking=h.voice.speak('A private spoken reply.');await flush();
 h.scope.stonicLocked=true;h.emit('stonic-lock',{});await speaking;
 assert.equal(h.voice.status().phase,'idle');assert.ok(h.audios.every(a=>a.paused));assert.equal(h.urls.size,0);
 assert.ok(h.requests().every(call=>call.options.signal.aborted));
 const before=h.requests().length;await h.voice.speak('Private content while locked');assert.equal(h.requests().length,before);
 h.scope.stonicLocked=false;const resumed=h.voice.speak('An unlocked reply.');await flush();await h.finish(resumed);
});

test('quiet mode cancels local playback and suppresses new speech without changing the saved voice preference',async()=>{
 const h=harness(),pending=h.voice.speak('A reply to stop');await flush();
 h.emit('stonic-feature-event',{type:'assistant.quiet',data:{active:true,until:Date.now()+300000}});await pending;
 assert.ok(h.audios.every(a=>a.paused));assert.equal(h.voice.status().quiet,true);assert.equal(h.voice.status().enabled,true);
 const before=h.requests().length;await h.voice.speak('Must stay written');assert.equal(h.requests().length,before);
 h.emit('stonic-feature-event',{type:'assistant.quiet',data:{active:false,until:null}});const resumed=h.voice.speak('Resume');await flush();await h.finish(resumed);
});

test('an offline typed reply follows the selected local speaker without invoking the original cloud voice',async()=>{const h=harness();h.state.settings.speechEngine='offline';const pending=h.voice.speak('A local typed fixture reply.');await h.finish(pending);assert.equal(h.calls.filter(call=>call.route==='features/voice/speak').length,1);assert.equal(h.requests().length,0);assert.equal(h.micRequests,0);});
test('manual read-aloud during an offline call stays local, interrupts old output and chunks long text',async()=>{const h=harness({live:true});h.liveState.offline=true;h.state.settings.speechEngine='elevenlabs';const text='This is a long local read aloud sentence. '.repeat(80),pending=h.voice.speak(text,{automatic:false});await h.finish(pending);const requests=h.calls.filter(call=>call.route==='features/voice/offline/speak');assert.ok(requests.length>1);assert.equal(requests.map(call=>call.options.body.text).join(''),text.trim());assert.ok(requests.every(call=>call.options.body.text.length<=5000));assert.equal(h.requests().length,0);assert.equal(h.elevenRequests().length,0);assert.ok(h.interrupts>=1);assert.equal(h.micRequests,0);});
test('ending an offline call cancels its manual read aloud instead of continuing with another provider',async()=>{const h=harness({live:true});h.liveState.offline=true;const pending=h.voice.speak('Offline session read aloud.');await flush();await flush();h.liveState.active=false;h.emit('stonic-voice',{active:false,phase:'idle'});await pending;assert.equal(h.voice.status().phase,'idle');assert.equal(h.calls.filter(call=>call.route==='features/voice/offline/speak').length,1);assert.equal(h.requests().length,0);assert.ok(h.calls[0].options.signal.aborted);});
