const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../frontend/live-voice.js'),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};

function harness(mode='original'){
  let now=100000,id=0,apiImpl,closeImpl,playImpl;
  const timers=new Map(),intervals=new Map(),peers=[],calls=[],events=[],streams=[],outputs=[],contexts=[],remoteSources=[];
  class Peer{
    constructor(){peers.push(this);this.iceGatheringState='complete';this.connectionState='connected';}
    addTrack(){}
    createDataChannel(){return this.channel={readyState:'open',send(){},close(){this.readyState='closed';}};}
    async createOffer(){return{sdp:'fixture-offer'};}
    async setLocalDescription(value){this.localDescription=value;}
    async setRemoteDescription(value){this.answer=value;}
    close(){this.connectionState='closed';this.onconnectionstatechange?.();}
  }
  class AudioContext{
    constructor(){this.state='running';this.resumes=0;contexts.push(this);}
    async resume(){this.resumes++;this.state='running';}
    createMediaStreamSource(source){if(!source)throw Error('Audio stream required');remoteSources.push(source);return{connect(){}};}
    createAnalyser(){return{getFloatTimeDomainData(values){values.fill(0);}};}
    close(){return closeImpl?.()||Promise.resolve();}
  }
  class ClockDate extends Date{static now(){return now;}}
  const scope={
    crypto:require('node:crypto').webcrypto,CustomEvent,AbortController,Float32Array,JSON,Date:ClockDate,performance:{now:()=>now},AudioContext,RTCPeerConnection:Peer,MediaStream:class{constructor(tracks){this.tracks=tracks;}getAudioTracks(){return this.tracks;}},
    setTimeout:(fn,delay)=>{timers.set(++id,{fn,at:now+delay});return id;},clearTimeout:key=>timers.delete(key),
    setInterval:fn=>{intervals.set(++id,fn);return id;},clearInterval:key=>intervals.delete(key),
    speechSynthesis:{cancel(){}},navigator:{mediaDevices:{getUserMedia:async()=>{const track={stopped:false,stop(){this.stopped=true;}};const stream={track,getAudioTracks:()=>[track],getTracks:()=>[track]};streams.push(stream);return stream;}}},
    document:{body:{classList:{toggle(){}},append(){}},createElement:()=>{const element={paused:true,pause(){this.paused=true;},remove(){},playCount:0,async play(){this.paused=false;this.playCount++;return playImpl?.(this);}};outputs.push(element);return element;}},
    dispatchEvent:event=>events.push(event),addEventListener(){},toast(){},
    workspace:{refresh:async()=>{},state:()=>({settings:{configured:true}}),api:async(route,options)=>{
      calls.push({route,options});const override=apiImpl?.(route,options);if(override!==undefined)return override;
      if(route==='features/status')return{settings:{voiceMode:mode,realtimeModel:'fixture-realtime'},wake:{running:false},originalVoice:{configured:true}};
      if(route==='features/voice/original/offer')return{sdp:'fixture-original-answer'};
      if(route==='features/voice/realtime')return{sdp:'fixture-realtime-answer',sessionId:'provider-'+peers.length};
      return{ok:true};
    }},
  };
  scope.window=scope;vm.runInNewContext(source,scope);
  return{
    voice:scope.stonicLiveVoice,peers,calls,events,streams,outputs,contexts,remoteSources,
    api:fn=>{apiImpl=fn;},close:fn=>{closeImpl=fn;},
    playback:fn=>{playImpl=fn;},
    state:(peer,state)=>{peer.connectionState=state;peer.onconnectionstatechange();},
    message:(peer,value)=>peer.channel.onmessage({data:JSON.stringify(value)}),
    tick:()=>{for(const fn of intervals.values())fn();},
    async advance(ms){now+=ms;for(const[key,timer]of [...timers])if(timer.at<=now){timers.delete(key);timer.fn();}await flush();},
    ended:()=>calls.filter(call=>['features/voice/original/hangup','features/voice/end'].includes(call.route)),
    errors:()=>events.filter(event=>event.type==='stonic-voice-error'),
  };
}

for(const mode of ['original','realtime']){
  test(mode+' plays streamless remote audio tracks and resumes a suspended output context',async()=>{
    const h=harness(mode);await h.voice.start();const peer=h.peers[0],track={kind:'audio',id:'remote-voice'},context=h.contexts[0],before=context.resumes;context.state='suspended';
    peer.ontrack({streams:[],track});await flush();
    assert.equal(h.outputs[0].srcObject.getAudioTracks()[0],track);assert.equal(h.remoteSources.at(-1),h.outputs[0].srcObject);
    assert.equal(h.outputs[0].playCount,1);assert.equal(context.resumes,before+1);assert.equal(h.errors().length,0);assert.equal(h.voice.status().playbackBlocked,false);
    await h.voice.stop();
  });
  test(mode+' exposes blocked playback and retries without ending or reopening the microphone',async()=>{
    const h=harness(mode);await h.voice.start();const peer=h.peers[0],track={kind:'audio',id:'blocked-voice'};
    h.playback(async()=>{throw Object.assign(new Error('Gesture required'),{name:'NotAllowedError'});});peer.ontrack({track});await flush();
    assert.equal(h.voice.status().active,true);assert.equal(h.voice.status().phase,'error');assert.equal(h.voice.status().playbackBlocked,true);
    assert.equal(h.errors().at(-1).detail.code,'audio_playback_blocked');assert.equal(h.errors().at(-1).detail.retryPlayback,true);
    peer.channel.onopen();assert.equal(h.voice.status().phase,'error','connection ready must not hide blocked audio');
    h.playback(async()=>{});assert.equal(await h.voice.retryPlayback(),true);
    assert.equal(h.voice.status().playbackBlocked,false);assert.equal(h.voice.status().phase,'listening');assert.equal(h.outputs[0].playCount,2);assert.equal(h.streams.length,1);assert.equal(h.streams[0].track.stopped,false);assert.equal(h.ended().length,0);
    await h.voice.stop();
  });
  test(mode+' ignores a stale playback failure after a new voice connection starts',async()=>{
    const h=harness(mode),attempt=deferred();await h.voice.start();const oldPeer=h.peers[0];h.playback(()=>attempt.promise);oldPeer.ontrack({track:{kind:'audio'}});await flush();
    await h.voice.stop();h.playback(async()=>{});await h.voice.start();h.peers[1].ontrack({track:{kind:'audio',id:'new-track'}});await flush();
    attempt.reject(Object.assign(new Error('Old blocked player'),{name:'NotAllowedError'}));await flush();
    assert.equal(h.voice.status().active,true);assert.equal(h.voice.status().playbackBlocked,false);assert.equal(h.errors().length,0);assert.equal(h.outputs[1].srcObject.getAudioTracks()[0].id,'new-track');
    await h.voice.stop();
  });
  test(mode+' original mic control mutes tracks without interrupting spoken output',async()=>{
    const h=harness(mode);await h.voice.start();const peer=h.peers[0];
    h.message(peer,mode==='original'?{type:'bot-started-speaking'}:{type:'output_audio_buffer.started'});
    h.voice.toggleMic();assert.equal(h.voice.status().muted,true);assert.equal(h.streams[0].track.enabled,false);assert.equal(h.voice.status().phase,'speaking');assert.equal(h.ended().length,0);
    h.voice.toggleMic();assert.equal(h.voice.status().muted,false);assert.equal(h.streams[0].track.enabled,true);await h.voice.stop();assert.equal(h.voice.status().muted,false);
  });
  test(mode+' voice preserves speech during a brief disconnect and resumes the same connection',async()=>{
    const h=harness(mode);await h.voice.start();const peer=h.peers[0];
    h.message(peer,mode==='original'?{type:'bot-started-speaking'}:{type:'output_audio_buffer.started'});
    h.state(peer,'disconnected');await h.advance(4999);
    assert.equal(h.voice.status().active,true);assert.equal(h.voice.status().phase,'speaking');assert.equal(h.ended().length,0);
    h.state(peer,'connected');await h.advance(5001);
    assert.equal(h.voice.status().active,true);assert.equal(h.errors().length,0);assert.equal(h.streams[0].track.stopped,false);
    await h.voice.stop();
  });
  test(mode+' voice ends a sustained disconnect after the recovery grace period',async()=>{
    const h=harness(mode);await h.voice.start();h.state(h.peers[0],'disconnected');await h.advance(5000);
    assert.equal(h.voice.status().active,false);assert.equal(h.voice.status().phase,'idle');assert.equal(h.ended().length,1);assert.equal(h.errors().length,1);assert.equal(h.streams[0].track.stopped,true);
  });
  test(mode+' voice ends failed connections immediately',async()=>{
    const h=harness(mode);await h.voice.start();h.state(h.peers[0],'failed');await flush();
    assert.equal(h.voice.status().active,false);assert.equal(h.ended().length,1);assert.equal(h.errors().length,1);
  });
  test(mode+' ignores old connection and data events after another call starts',async()=>{
    const h=harness(mode);await h.voice.start();const oldPeer=h.peers[0];await h.voice.stop();await h.voice.start();
    const ended=h.ended().length;h.state(oldPeer,'failed');oldPeer.channel.onopen();
    h.message(oldPeer,{type:'server-message',data:{type:'stonic-error',fatal:true,detail:'stale'}});
    h.message(oldPeer,{type:'server-message',data:{type:'stonic-idle'}});
    h.message(oldPeer,{type:'output_audio_buffer.started'});oldPeer.ontrack({streams:[h.streams[0]]});await h.advance(6000);
    assert.equal(h.voice.status().active,true);assert.equal(h.voice.status().phase,'connecting');assert.equal(h.ended().length,ended);assert.equal(h.errors().length,0);
    await h.voice.stop();
  });
}

test('ElevenLabs voices an original continuous call while Gemini keeps listening and controls interruptions',async()=>{
  const h=harness('original');h.api(route=>{if(route==='features/status')return{settings:{voiceMode:'original',realtimeModel:''},wake:{running:false},originalVoice:{configured:true},elevenLabs:{enabled:true,configured:true}};if(route==='features/voice/elevenlabs/speak')return{mime:'audio/mpeg',audio:Buffer.from('fixture').toString('base64')};});
  await h.voice.start();const peer=h.peers[0];peer.channel.onopen();peer.ontrack({track:{kind:'audio',id:'gemini-voice'}});assert.equal(h.outputs[0].muted,true,'Gemini audio is muted while ElevenLabs is selected');
  h.message(peer,{type:'bot-started-speaking'});h.message(peer,{type:'bot-transcription',data:{text:'A complete reply from Gemini.'}});h.message(peer,{type:'bot-stopped-speaking'});await flush();
  assert.ok(h.calls.some(call=>call.route==='features/voice/elevenlabs/speak'));assert.ok(h.outputs[1]);assert.equal(h.outputs[1].src,'data:audio/mpeg;base64,'+Buffer.from('fixture').toString('base64'));assert.equal(h.outputs[1].playCount,1);
  h.message(peer,{type:'user-started-speaking'});assert.equal(h.outputs[1].paused,true,'A user interruption stops ElevenLabs playback');assert.equal(h.voice.status().active,true);await h.voice.stop();
});

test('starting another call waits for old audio and backend cleanup without a late hangup',async()=>{
  const h=harness(),audioClosed=deferred(),hungUp=deferred();await h.voice.start();
  h.close(()=>audioClosed.promise);h.api(route=>route==='features/voice/original/hangup'?hungUp.promise:undefined);
  const stopping=h.voice.stop(),starting=h.voice.start();await flush();assert.equal(h.peers.length,1);
  audioClosed.resolve();await flush();assert.equal(h.peers.length,1);hungUp.resolve({ok:true});await stopping;await starting;
  assert.equal(h.peers.length,2);assert.equal(h.voice.status().active,true);assert.equal(h.voice.status().phase,'connecting');assert.equal(h.ended().length,1);
  h.close(()=>Promise.resolve());h.api(()=>undefined);await h.voice.stop();
});

test('a rejected offer from an old call cannot stop a newer call',async()=>{
  const h=harness(),offer=deferred(),entered=deferred();h.api(route=>{if(route==='features/voice/original/offer'){entered.resolve();return offer.promise;}});
  const oldStart=h.voice.start();await entered.promise;await h.voice.stop();h.api(()=>undefined);await h.voice.start();
  const ended=h.ended().length;offer.reject(new Error('old offer failed'));await oldStart;
  assert.equal(h.voice.status().active,true);assert.equal(h.ended().length,ended);assert.equal(h.errors().length,0);await h.voice.stop();
});

test('a late heartbeat rejection from an old Realtime call cannot stop its replacement',async()=>{
  const h=harness('realtime'),heartbeat=deferred();await h.voice.start();h.api(route=>route==='features/voice/heartbeat'?heartbeat.promise:undefined);h.tick();
  assert.ok(h.calls.some(call=>call.route==='features/voice/heartbeat'));await h.voice.stop();h.api(()=>undefined);await h.voice.start();
  const ended=h.ended().length;heartbeat.reject(new Error('old heartbeat failed'));await flush();
  assert.equal(h.voice.status().active,true);assert.equal(h.ended().length,ended);await h.voice.stop();
});

test('a late Realtime offer answer closes only its obsolete provider session',async()=>{
  const h=harness('realtime'),offer=deferred(),entered=deferred();h.api(route=>{if(route==='features/voice/realtime'){entered.resolve();return offer.promise;}});
  const oldStart=h.voice.start();await entered.promise;await h.voice.stop();h.api(()=>undefined);await h.voice.start();offer.resolve({sdp:'obsolete-answer',sessionId:'obsolete-provider'});await oldStart;
  assert.equal(h.voice.status().active,true);assert.equal(h.ended().length,1);assert.equal(h.ended()[0].options.body.sessionId,'obsolete-provider');await h.voice.stop();
  assert.equal(h.ended().at(-1).options.body.sessionId,'provider-2');
});
