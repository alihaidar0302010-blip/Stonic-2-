/* One original Stonic speaker for typed replies and manual read-aloud. */
(() => {
  let generation=0,sequence=null,context=null,phase='idle',error='',errorMessage='',ready=false,liveDelivery=false,preferenceGeneration=0,row,toggle,stopButton,playButton,setupButton,label;
  const live=()=>window.stonicLiveVoice?.status().active===true;
  const settings=()=>window.workspace?.state().settings||{};
  const quiet=()=>window.stonicQuiet?.active===true&&(window.stonicQuiet.until===null||Date.now()<window.stonicQuiet.until);
  const enabled=()=>settings().autoSpeak!==false;
  const current=reply=>sequence===reply&&!reply.controller.signal.aborted;
  function render(){
    if(!row)return;toggle.textContent=enabled()?'Voice replies on':'Voice replies off';toggle.setAttribute('aria-pressed',String(enabled()));
    stopButton.hidden=!['preparing','speaking','ready'].includes(phase)&&!liveDelivery&&!(live()&&window.stonicAudio?.speaking);
    playButton.hidden=phase!=='ready';setupButton.hidden=error!=='original_voice_setup_required';
    label.textContent=quiet()?'Quiet mode · say “resume speaking”':phase==='preparing'?'Preparing voice…':phase==='speaking'?'Speaking…':phase==='ready'?'Press Play to hear reply':error==='original_voice_setup_required'?'Connect voice to hear replies':phase==='error'?'Voice unavailable':'';
  }
  function update(value){
    phase=value;render();dispatchEvent(new CustomEvent('stonic-chat-speech',{detail:{phase,enabled:enabled(),inOfflineCall:sequence?.startedInOfflineCall===true,error,message:errorMessage}}));
    if(!live()){
      Object.assign(window.stonicAudio,{phase:value==='idle'||value==='error'||value==='ready'?'idle':value==='preparing'?'thinking':'speaking',speaking:value==='speaking',listening:false,level:0});
      dispatchEvent(new CustomEvent('stonic-voice',{detail:{active:false,phase:window.stonicAudio.phase,source:'chat'}}));
    }
  }
  function releaseAudio(reply){
    cancelAnimationFrame(reply.frame);reply.frame=0;
    const finish=reply.finish;reply.finish=null;finish?.({cancelled:true});
    if(window.stonicAudio.aiAnalyser===reply.analyser)window.stonicAudio.aiAnalyser=null;
    reply.source?.disconnect();reply.analyser?.disconnect();reply.source=null;reply.analyser=null;
    if(reply.audio){reply.audio.onended=null;reply.audio.onerror=null;reply.audio.pause();reply.audio.removeAttribute('src');reply.audio.load();reply.audio=null;}
    if(reply.url){URL.revokeObjectURL(reply.url);reply.url='';}
  }
  function clearLocal(){
    generation++;streamState=null;const previous=sequence;sequence=null;if(previous){previous.controller.abort();releaseAudio(previous);}
    error='';errorMessage='';update('idle');
  }
  function stop(){liveDelivery=false;clearLocal();if(live())window.stonicLiveVoice.interrupt();}
  async function unlock(){
    if(live())return;
    try{context ||= new AudioContext();if(context.state==='suspended')await context.resume();}catch{}
  }
  function meter(reply,audio){
    if(!context||reply.source)return;
    try{
      const source=context.createMediaElementSource(audio),analyser=context.createAnalyser();reply.source=source;reply.analyser=analyser;analyser.fftSize=512;source.connect(context.destination);source.connect(analyser);window.stonicAudio.aiAnalyser=analyser;
      const samples=new Float32Array(analyser.fftSize);let previous=0;
      const sample=time=>{if(!current(reply)||reply.audio!==audio)return;if(time-previous>=40){previous=time;analyser.getFloatTimeDomainData(samples);let sum=0;for(const n of samples)sum+=n*n;window.stonicAudio.level=Math.min(1,Math.sqrt(sum/samples.length)*8);}reply.frame=requestAnimationFrame(sample);};
      reply.frame=requestAnimationFrame(sample);
    }catch{} // Playback remains usable when the browser cannot attach an audio meter.
  }
  async function play(){
    const reply=sequence,audio=reply?.audio;if(!reply||!audio||!current(reply))return;
    if(reply.playing)return reply.playing;
    const attempt=(async()=>{
      await unlock();if(!current(reply)||reply.audio!==audio)return;meter(reply,audio);
      try{await audio.play();if(current(reply)&&reply.audio===audio)update('speaking');}
      catch(e){if(!current(reply)||reply.audio!==audio)return;if(e.name==='NotAllowedError'){update('ready');return;}reply.finish?.({error:new Error('Stonic could not play the spoken reply.')});}
    })();reply.playing=attempt;
    try{await attempt;}finally{if(reply.playing===attempt)reply.playing=null;}
  }
  // Keep the first audio quick, then use larger chunks while the previous one plays.
  function chunks(text){
    const result=[];let start=0;
    while(start<text.length){
      const limit=result.length?1560:240;let end=Math.min(start+limit,text.length);
      // A short complete first sentence reaches the speaker sooner. Preserve
      // exact text, including whitespace, and keep later chunks large enough
      // to avoid one provider request per sentence.
      if(!result.length&&end<text.length){const sentence=/[.!?؟۔](?:["'”’)]*)\s+/g;sentence.lastIndex=start+60;const match=sentence.exec(text);if(match&&match.index+match[0].length<=end)end=match.index+match[0].length;}
      if(end<text.length){let boundary=end;while(boundary>start&&!/\s/.test(text[boundary-1]))boundary--;if(boundary>start)end=boundary;else if(/[\uD800-\uDBFF]/.test(text[end-1]))end--;}
      result.push(text.slice(start,end));start=end;
    }
    return result;
  }
  async function synthesize(reply,text){
    let onAbort;
    try{
      if(!current(reply))return{cancelled:true};
      const signal=reply.controller.signal,aborted=new Promise(resolve=>{onAbort=()=>resolve({cancelled:true});signal.addEventListener('abort',onAbort,{once:true});});
      const selectedEngine=settings().speechEngine;
      const route=reply.startedInOfflineCall
        ?'features/voice/offline/speak'
        :reply.startedInCall
        ?'features/voice/original/speak'
        :['stonic','hermes','elevenlabs','offline'].includes(selectedEngine)
          ?'features/voice/speak'
          :settings().elevenLabsEnabled===true
            ?'features/voice/elevenlabs/speak'
            :'features/voice/original/speak';
      const work=Promise.resolve(workspace.api(route,{method:'POST',body:{text},signal})).then(result=>({result}),error=>({error}));
      return await Promise.race([work,aborted]);
    }catch(error){return{error};} // A prefetched rejection is always observed, including after Stop.
    finally{if(onAbort)reply.controller.signal.removeEventListener('abort',onAbort);}
  }
  async function playChunk(reply,result){
    if(!['audio/wav','audio/mpeg'].includes(result.mime)||typeof result.audio!=='string')throw new Error('The voice engine returned invalid audio.');
    const binary=atob(result.audio),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
    reply.url=URL.createObjectURL(new Blob([bytes],{type:result.mime}));const audio=new Audio(reply.url);reply.audio=audio;
    const ended=new Promise(resolve=>{reply.finish=resolve;});
    audio.onended=()=>{if(current(reply)&&reply.audio===audio)reply.finish?.({ended:true});};
    audio.onerror=()=>{if(current(reply)&&reply.audio===audio)reply.finish?.({error:new Error('Stonic could not play the spoken reply.')});};
    void play();const outcome=await ended;releaseAudio(reply);if(outcome.error)throw outcome.error;return outcome.ended===true;
  }
  async function speak(text,{automatic=false,source='chat'}={}){if(window.stonicLocked===true||quiet())return;
    if(automatic&&!enabled())return;const full=String(text||'').trim();if(!full)return;
    if(automatic&&streamState&&streamState.reply&&current(streamState.reply)){
      const s=streamState;streamState=null;
      enqueueStreamText(s,full,true);
      return;
    }
    if(live()&&(sequence?.startedInCall||liveDelivery||window.stonicLiveVoice?.status().offline===true))window.stonicLiveVoice.interrupt();liveDelivery=false;clearLocal();
    const reply={id:generation,controller:new AbortController(),startedInCall:live(),startedInOfflineCall:live()&&window.stonicLiveVoice?.status().offline===true,automatic,origin:source,audio:null,url:'',frame:0,source:null,analyser:null,finish:null,playing:null};sequence=reply;update('preparing');
    try{
      const parts=reply.startedInCall&&!reply.startedInOfflineCall?[full]:chunks(full);let pending=synthesize(reply,parts[0]);
      for(let index=0;index<parts.length;index++){
        const outcome=await pending;if(!current(reply))return;if(outcome.error)throw outcome.error;
        const result=outcome.result;
        if(result.suppressed){clearLocal();return;}
        if(result.deliveredLive){liveDelivery=true;sequence=null;update('idle');return;}
        if(live()&&!reply.startedInCall){clearLocal();return;}
        const playing=playChunk(reply,result);
        // At most one synthesized chunk waits behind the one being played.
        pending=index+1<parts.length?synthesize(reply,parts[index+1]):null;
        if(!await playing||!current(reply))return;
        if(pending)update('preparing');
      }
      if(current(reply))clearLocal();
    }catch(e){
      if(!current(reply)||e.name==='AbortError')return;clearLocal();error=e.code||'speech_failed';errorMessage=e.message||'Spoken reply failed.';update('error');workspace.toast(errorMessage);
    }
  }
  // Sentence-streaming queue: sends completed sentences to ElevenLabs while Gemini is still streaming.
  let streamState=null;
  function extractReadySentences(buffer,flush){
    const ready=[];let rest=buffer;
    for(;;){
      const match=/[.!?؟۔](?:["'”’)]*)\s+/.exec(rest);
      if(match&&match.index+match[0].length>=24){ready.push(rest.slice(0,match.index+match[0].length).trim());rest=rest.slice(match.index+match[0].length);continue;}
      if(rest.length>260){const cut=rest.lastIndexOf(' ',240);const idx=cut>40?cut:240;ready.push(rest.slice(0,idx).trim());rest=rest.slice(idx).trim();continue;}
      break;
    }
    if(flush&&rest.trim()){ready.push(rest.trim());rest='';}
    return{ready:ready.filter(Boolean),rest};
  }
  function pumpStream(s){
    if(s.pumping||!current(s.reply))return;
    s.pumping=true;
    (async()=>{
      try{
        while(s.queue.length&&current(s.reply)){
          const item=s.queue.shift();
          const outcome=await item.promise;if(!current(s.reply))return;
          if(outcome.error)throw outcome.error;
          const result=outcome.result;
          if(result.suppressed){clearLocal();return;}
          if(result.deliveredLive){liveDelivery=true;sequence=null;update('idle');return;}
          if(live()&&!s.reply.startedInCall){clearLocal();return;}
          if(!await playChunk(s.reply,result)||!current(s.reply))return;
          if(s.queue.length)update('preparing');
        }
        if(s.done&&!s.queue.length&&current(s.reply))clearLocal();
      }catch(e){
        if(!current(s.reply)||e.name==='AbortError')return;clearLocal();error=e.code||'speech_failed';errorMessage=e.message||'Spoken reply failed.';update('error');workspace.toast(errorMessage);
      }finally{s.pumping=false;}
    })();
  }
  function enqueueStreamText(s,fullText,flush){
    if(window.stonicLocked===true||quiet()||!enabled()||live())return;
    if(fullText.length<s.consumed)return;
    const delta=fullText.slice(s.consumed);
    s.consumed=fullText.length;
    const {ready,rest}=extractReadySentences(s.buffer+delta,flush);
    s.buffer=rest;
    if(flush)s.done=true;
    for(const sentence of ready){
      if(!current(s.reply))return;
      s.queue.push({text:sentence,promise:synthesize(s.reply,sentence)});
    }
    if(s.queue.length)pumpStream(s);
    else if(s.done&&!s.pumping&&current(s.reply))clearLocal();
  }
  function onAssistantDelta(detail){
    if(window.stonicLocked===true||quiet()||!enabled()||live())return;
    const text=String(detail?.text||'');const requestId=String(detail?.requestId||'');
    if(!text||!requestId)return;
    if(!streamState||streamState.requestId!==requestId||!current(streamState.reply)){
      liveDelivery=false;clearLocal();
      const reply={id:generation,controller:new AbortController(),startedInCall:false,startedInOfflineCall:false,automatic:true,origin:'chat-stream',audio:null,url:'',frame:0,source:null,analyser:null,finish:null,playing:null};
      sequence=reply;streamState={requestId,reply,consumed:0,buffer:'',queue:[],pumping:false,done:false};
      update('preparing');
    }
    enqueueStreamText(streamState,text,false);
  }
  async function setEnabled(value){
    const version=++preferenceGeneration;settings().autoSpeak=value===true;if(!value)stop();else render();
    const result=await workspace.api('settings',{method:'POST',body:{autoSpeak:value===true}});if(version===preferenceGeneration){workspace.state().settings=result.settings;render();}
  }
  function init(){
    if(ready||!window.workspace||!document.querySelector('.right-tabs'))return;ready=true;
    row=document.createElement('div');row.id='chat-speech-controls';row.setAttribute('aria-label','Spoken chat replies');
    toggle=document.createElement('button');toggle.id='chat-speech-toggle';toggle.type='button';toggle.title='Speak new chat replies with the selected voice provider';toggle.onclick=()=>setEnabled(!enabled()).catch(e=>workspace.toast(e.message));
    label=document.createElement('span');label.setAttribute('role','status');
    stopButton=document.createElement('button');stopButton.type='button';stopButton.textContent='Stop voice';stopButton.onclick=stop;
    playButton=document.createElement('button');playButton.type='button';playButton.textContent='Play reply';playButton.onclick=()=>play().catch(e=>workspace.toast(e.message));
    setupButton=document.createElement('button');setupButton.type='button';setupButton.textContent='Voice setup';setupButton.onclick=()=>window.stonicFeatures?.open(settings().conversationProvider==='gemini'?'smart':'voice');
    row.append(toggle,label,playButton,setupButton,stopButton);document.querySelector('.right-tabs').after(row);render();
  }
  window.stonicChatSpeech={speak,stop,play,unlock,setEnabled,status:()=>({phase,enabled:enabled(),quiet:quiet(),inOfflineCall:sequence?.startedInOfflineCall===true,source:sequence?.origin||null,error,message:errorMessage})};
  addEventListener('stonic-chat-answer',e=>void speak(e.detail.text,{automatic:true}));
  addEventListener('stonic-voice',e=>{if(e.detail.source==='chat')return;if(!e.detail.active){liveDelivery=false;if(sequence?.startedInCall)clearLocal();}if(e.detail.active&&sequence&&!sequence.startedInCall)clearLocal();render();});
  addEventListener('workspace-state',()=>{if(!enabled()&&sequence?.automatic)stop();render();});addEventListener('workspace-ready',init);addEventListener('latest-ready',init);
  addEventListener('stonic-lock',stop);addEventListener('stonic-feature-event',event=>{if(event.detail?.type==='assistant.delta'){onAssistantDelta(event.detail.data);return;}if(event.detail?.type==='assistant.quiet'){window.stonicQuiet=event.detail.data;if(quiet())clearLocal();update(phase);}if(event.detail?.type==='lock.changed'&&event.detail.data?.status?.locked)stop();});
  addEventListener('pagehide',()=>{liveDelivery=false;clearLocal();context?.close().catch(()=>{});context=null;});init();
})();
