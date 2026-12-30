(() => {
  let active=false,muted=false,phase='idle',stream,pc,channel,audio,context,timer,request,recording,sessionId,callChatId,history=[],historyWrites=Promise.resolve(),resumeWake=false,generation=0,original=false,providerSession,disconnectTimer,stopping=Promise.resolve(),playbackBlocked=false,liveSpeechController,liveSpeechAudio,liveSpeechText='',liveElevenLabs=false;
  let offlineCleanup=null,offlinePlaybackCleanup=null,offlineCaptureReset=null,offlineManualSpeech=false,offlineCall=false;
  window.stonicAudio={level:0,speaking:false,listening:false,phase:'idle'};
  const quiet=()=>window.stonicQuiet?.active===true&&(window.stonicQuiet.until===null||Date.now()<window.stonicQuiet.until);
  addEventListener('stonic-feature-event',event=>{if(event.detail?.type==='assistant.quiet'){window.stonicQuiet=event.detail.data;if(audio)audio.muted=quiet()||liveElevenLabs;if(quiet()){cancelLiveSpeech();clearOfflinePlayback();if(offlineCall&&active){playbackBlocked=false;update('listening');}}}});
  addEventListener('stonic-chat-speech',event=>{if(!active||!offlineCall)return;const value=event.detail||{};if(value.inOfflineCall&&['preparing','speaking','ready'].includes(value.phase)){offlineManualSpeech=true;update(value.phase==='speaking'?'speaking':'thinking');}else if(offlineManualSpeech&&['idle','error'].includes(value.phase)){offlineManualSpeech=false;offlineCaptureReset?.();update('listening');}});
  const event=(type,data)=>dispatchEvent(new CustomEvent(type,{detail:data}));
  const update=value=>{phase=playbackBlocked&&value!=='idle'?'error':value;Object.assign(window.stonicAudio,{phase,speaking:phase==='speaking',listening:phase==='listening'&&!muted});document.body.classList.toggle('live-call',active);event('stonic-voice',{active,phase,muted,playbackBlocked});};
  const api=(route,body,signal)=>workspace.api('features/'+route,{method:'POST',body,...(signal?{signal}:{})});
  function saveHistory(messages,chatId=callChatId,voiceSession=sessionId){if(!messages.length)return historyWrites;const send=()=>api('voice/transcript',{chatId,sessionId:voiceSession,messages});const write=historyWrites.catch(()=>{}).then(send);historyWrites=write;write.catch(error=>event('stonic-voice-error',{message:'Voice history could not be saved: '+error.message}));return write;}
  function transcript(role,text,partial=false){const id=partial?undefined:crypto.randomUUID();event('stonic-transcript',{id,chatId:callChatId,role,text,partial});if(!partial&&text){const message={id,role,content:text,createdAt:new Date().toISOString()};history.push(message);void saveHistory([message]);}}
  function level(source,kind='mic'){const analyser=context.createAnalyser();analyser.fftSize=512;source.connect(analyser);window.stonicAudio[kind==='ai'?'aiAnalyser':'micAnalyser']=analyser;const samples=new Float32Array(analyser.fftSize);return()=>{analyser.getFloatTimeDomainData(samples);let sum=0;for(const n of samples)sum+=n*n;return Math.sqrt(sum/samples.length);};}
  function playbackError(cause,gen,player){
    if(gen!==generation||!active||audio!==player)return;
    playbackBlocked=true;update('error');
    const blocked=cause?.name==='NotAllowedError';
    event('stonic-voice-error',{code:blocked?'audio_playback_blocked':'audio_playback_failed',retryPlayback:true,message:blocked?'Audio playback was blocked. Press Play voice to hear Stonic.':'Stonic could not play the voice audio. Press Play voice to try again.'});
  }
  async function retryPlayback(){
    const gen=generation,player=audio,currentContext=context;
    if(!active||!player||(!player.srcObject&&!player.src))return false;
    try{
      if(currentContext?.state==='suspended')await currentContext.resume();
      if(gen!==generation||!active||audio!==player)return false;
      await player.play();
      if(gen!==generation||!active||audio!==player)return false;
      const wasBlocked=playbackBlocked;playbackBlocked=false;
      if(wasBlocked)update(offlineCall?'speaking':'listening');
      return true;
    }catch(cause){playbackError(cause,gen,player);return false;}
  }
  function attachRemoteAudio(trackEvent,gen,measure){
    if(gen!==generation||!active)return;
    const player=audio;
    try{
      const remote=trackEvent.streams?.[0]||(trackEvent.track?new MediaStream([trackEvent.track]):null);
      if(!remote)throw new Error('The voice connection supplied no audio track.');
      player.srcObject=remote;
      // Meter failure must not prevent the media element from playing audio.
      try{measure(level(context.createMediaStreamSource(remote),'ai'));}catch{measure(()=>0);}
      void retryPlayback();
    }catch(cause){playbackError(cause,gen,player);}
  }
  function clearOfflinePlayback(){const cleanup=offlinePlaybackCleanup;offlinePlaybackCleanup=null;cleanup?.();}
  function cancelLiveSpeech(){liveSpeechController?.abort();liveSpeechController=null;if(liveSpeechAudio){liveSpeechAudio.onended=null;liveSpeechAudio.onerror=null;liveSpeechAudio.pause();liveSpeechAudio.remove();liveSpeechAudio=null;}}
  async function speakLiveElevenLabs(text,gen){if(quiet())return;
    cancelLiveSpeech();const controller=new AbortController();liveSpeechController=controller;
    try{const result=await api('voice/elevenlabs/speak',{text},controller.signal);if(gen!==generation||!active||controller.signal.aborted)return;const player=document.createElement('audio');player.autoplay=true;player.src='data:'+result.mime+';base64,'+result.audio;liveSpeechAudio=player;document.body.append(player);player.onended=()=>{if(gen===generation&&liveSpeechAudio===player){cancelLiveSpeech();update('listening');}};player.onerror=()=>{if(gen===generation&&liveSpeechAudio===player){cancelLiveSpeech();event('stonic-voice-error',{message:'ElevenLabs audio could not play. Check Voice settings.'});update('listening');}};update('speaking');await player.play();}
    catch(error){if(gen===generation&&active&&error.name!=='AbortError'&&error.code!=='elevenlabs_cancelled'){cancelLiveSpeech();event('stonic-voice-error',{message:error.message||'ElevenLabs speech failed.'});update('listening');}}
  }
  function watchConnection(connection,gen,message){
    // WebRTC can recover from disconnected; failed/closed are terminal.
    const current=()=>active&&gen===generation&&pc===connection;
    const ended=()=>{if(current()){event('stonic-voice-error',{message});void stop();}};
    connection.onconnectionstatechange=()=>{
      if(!current())return;clearTimeout(disconnectTimer);disconnectTimer=null;
      if(connection.connectionState==='disconnected')disconnectTimer=setTimeout(()=>{disconnectTimer=null;if(current()&&connection.connectionState==='disconnected')ended();},5000);
      else if(['failed','closed'].includes(connection.connectionState))ended();
    };
  }
  async function stop(){
    // Detach the old call before awaiting cleanup, and finish its hangup before a new offer.
    const gen=++generation,wasOffline=offlineCall,wasOriginal=original,previousProvider=providerSession,previousContext=context,previousHistory=history,previousSession=sessionId,previousChat=callChatId,shouldResumeWake=resumeWake;
    clearOfflinePlayback();offlineCleanup?.();offlineCleanup=null;offlineCaptureReset=null;offlineManualSpeech=false;offlineCall=false;
    active=false;muted=false;original=false;providerSession=null;context=null;history=[];resumeWake=false;playbackBlocked=false;cancelLiveSpeech();liveSpeechText='';liveElevenLabs=false;
    request?.abort();request=null;clearInterval(timer);clearTimeout(disconnectTimer);disconnectTimer=null;
    try{if(recording?.state==='recording')recording.stop();}catch{}recording=null;
    channel?.close();channel=null;pc?.close();pc=null;stream?.getTracks().forEach(t=>t.stop());stream=null;
    if(audio){audio.pause();audio.srcObject=null;audio.remove();audio=null;}speechSynthesis?.cancel();Object.assign(window.stonicAudio,{level:0,micLevel:0,outputLevel:0,micAnalyser:null,aiAnalyser:null});update('idle');
    const cleanup=[stopping];if(previousContext)cleanup.push(previousContext.close());
    if(previousProvider)cleanup.push(api('voice/end',{sessionId:previousProvider}));
    if(wasOffline)cleanup.push(api('voice/offline/session',{sessionId:previousSession,active:false}));
    if(wasOriginal)cleanup.push(api('voice/original/hangup',{}));
    if(previousHistory.length)cleanup.push(saveHistory(previousHistory,previousChat,previousSession));
    stopping=Promise.allSettled(cleanup).then(()=>{});await stopping;
    if(shouldResumeWake&&gen===generation)api('wake/start',{confirmed:true}).catch(e=>toast(e.message));
  }
  async function start({chatId}={}){if(active)return;const gen=++generation;sessionId=crypto.randomUUID();callChatId=chatId||window.stonicOriginal?.workspaceSnapshot?.()?.chatId||sessionId;history=[];active=true;update('connecting');
    try{
      await stopping;if(gen!==generation)return;await workspace.refresh();const features=await workspace.api('features/status');if(gen!==generation)return;resumeWake=features.wake.running;if(resumeWake)await api('wake/stop',{});if(gen!==generation)return;
      const voiceMode=features.settings.speechEngine==='offline'?'offline':features.settings.speechEngine==='hermes'?'compatible':features.settings.voiceMode;
      if(voiceMode==='offline'){await api('voice/offline/check',{});if(gen!==generation)return;}else if(voiceMode==='original'){
        if(!features.originalVoice?.configured)throw Object.assign(new Error('Connect the original Stonic voice engine in Voice setup first.'),{code:'original_voice_setup_required'});
      }else{
        if(!workspace.state().settings.configured)throw new Error('Add your Gemini API key in Settings → AI Engine first.');
        if(voiceMode==='realtime'&&!features.settings.realtimeModel)throw new Error('Choose a Realtime model in Voice setup first.');
        if(voiceMode==='compatible'&&!workspace.state().settings.speechModel)throw new Error('Choose a transcription model in AI Engine settings before using compatible live voice.');
      }
      const inputStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:{ideal:1},latency:{ideal:0.02}}});if(gen!==generation){inputStream.getTracks().forEach(t=>t.stop());return;}stream=inputStream;
      context=new AudioContext();await context.resume();if(gen!==generation)return;const micLevel=level(context.createMediaStreamSource(stream));
      if(voiceMode==='offline'){await offlineConversation(features,gen);return;}
      if(voiceMode==='compatible'){await compatible(features,micLevel,gen);return;}
      if(voiceMode==='original'){if(!features.originalVoice?.configured)throw new Error('Configure the recovered voice engine in Voice setup first.');await originalEngine(micLevel,gen,features.elevenLabs);return;}
      pc=new RTCPeerConnection();audio=document.createElement('audio');audio.autoplay=true;audio.hidden=true;audio.muted=quiet();document.body.append(audio);let outputLevel=()=>0;
      pc.ontrack=e=>attachRemoteAudio(e,gen,measure=>{outputLevel=measure;});
      for(const track of stream.getAudioTracks())pc.addTrack(track,stream);
      channel=pc.createDataChannel('oai-events');let partial='';
      channel.onopen=()=>{if(gen===generation)update('listening');};channel.onmessage=e=>{if(gen!==generation)return;let value;try{value=JSON.parse(e.data);}catch{return;}
        if(value.type==='error')event('stonic-voice-error',{message:value.error?.message||'The voice provider reported an error.'});
        if(value.type==='input_audio_buffer.speech_started'){event('stonic-user-speaking',{speaking:true});update('listening');partial='';}
        if(value.type==='input_audio_buffer.speech_stopped'){event('stonic-user-speaking',{speaking:false});update('thinking');}
        if(value.type==='output_audio_buffer.started')update('speaking');
        if(['output_audio_buffer.stopped','output_audio_buffer.cleared'].includes(value.type))update('listening');
        if(value.type==='response.output_audio_transcript.delta'){partial+=value.delta||'';transcript('assistant',partial,true);}
        if(value.type==='response.output_audio_transcript.done'){transcript('assistant',value.transcript||partial);partial='';}
        if(value.type==='conversation.item.input_audio_transcription.completed')transcript('user',value.transcript);
      };
      const connection=pc;watchConnection(connection,gen,'The voice connection ended.');
      const offer=await connection.createOffer();if(gen!==generation)return;await connection.setLocalDescription(offer);if(gen!==generation)return;const answer=await api('voice/realtime',{sdp:offer.sdp});if(gen!==generation){if(answer.sessionId)api('voice/end',{sessionId:answer.sessionId}).catch(()=>{});return;}providerSession=answer.sessionId;await connection.setRemoteDescription({type:'answer',sdp:answer.sdp});if(gen!==generation)return;let lastPing=0;timer=setInterval(()=>{if(gen!==generation)return;window.stonicAudio.level=Math.min(1,(phase==='speaking'?outputLevel():micLevel())*7);if(providerSession&&Date.now()-lastPing>15000){lastPing=Date.now();api('voice/heartbeat',{sessionId:providerSession}).catch(()=>{if(gen===generation)void stop();});}},40);
    }catch(error){if(gen!==generation)return;event('stonic-voice-error',{message:error.message});await stop();throw error;}
  }
  async function originalEngine(micLevel,gen,elevenStatus={}){
    original=true;liveElevenLabs=elevenStatus.enabled===true&&elevenStatus.configured===true;liveSpeechText='';pc=new RTCPeerConnection();audio=document.createElement('audio');audio.autoplay=true;audio.hidden=true;audio.muted=quiet()||liveElevenLabs;document.body.append(audio);let outputLevel=()=>0,lastPing=0,lastOutputAt=0;
    pc.ontrack=e=>attachRemoteAudio(e,gen,measure=>{outputLevel=measure;});
    for(const track of stream.getAudioTracks())pc.addTrack(track,stream);
    channel=pc.createDataChannel('pipecat');
    channel.onopen=()=>{if(gen!==generation)return;channel.send(JSON.stringify({id:crypto.randomUUID(),label:'rtvi-ai',type:'client-ready',data:{version:'1.0.0'}}));update('listening');};
    channel.onmessage=e=>{if(gen!==generation)return;try{
      const v=JSON.parse(e.data),data=v.data||v;
      if(data.type==='stonic-idle'){void stop();return;}
      if(data.type==='stonic-error'||v.type==='error'){event('stonic-voice-error',{message:data.message||data.detail||data.error||data.code});if(data.fatal||data.permanent)void stop();}
      if(v.type==='user-transcription'&&data.text){transcript('user',data.text,!data.final);if(data.final)update('thinking');}
      if(v.type==='bot-transcription'&&data.text){liveSpeechText=String(data.text).trim().slice(0,12000);transcript('assistant',data.text);}
      if(data.type==='stonic-phase'&&['listening','transcribing','thinking'].includes(data.phase))update(data.phase);
      if(data.type==='stonic-latency')event('stonic-voice-timing',{type:'reply',ms:data.ms});
      if(v.type==='bot-started-speaking'){liveSpeechText='';if(audio&&liveElevenLabs)audio.muted=true;update('speaking');}
      if(v.type==='user-started-speaking'){cancelLiveSpeech();event('stonic-user-speaking',{speaking:true});}if(v.type==='user-stopped-speaking')event('stonic-user-speaking',{speaking:false});
      if(v.type==='bot-stopped-speaking'){if(liveElevenLabs&&liveSpeechText){if(audio)audio.muted=true;void speakLiveElevenLabs(liveSpeechText,gen);}else{if(audio)audio.muted=quiet();update('listening');}}else if(v.type==='user-started-speaking')update('listening');if(v.type==='user-stopped-speaking')update('transcribing');
    }catch{}};
    const connection=pc;watchConnection(connection,gen,'The original voice connection ended.');
    const offer=await connection.createOffer();if(gen!==generation)return;await connection.setLocalDescription(offer);if(gen!==generation)return;await new Promise(resolve=>{if(connection.iceGatheringState==='complete')return resolve();const timeout=setTimeout(resolve,5000);connection.onicegatheringstatechange=()=>{if(connection.iceGatheringState==='complete'){clearTimeout(timeout);resolve();}};});if(gen!==generation)return;request=new AbortController();const answer=await api('voice/original/offer',{sdp:connection.localDescription.sdp,type:'offer',chatId:callChatId},request.signal);if(gen!==generation)return;await connection.setRemoteDescription({type:answer.type||'answer',sdp:answer.sdp});if(gen!==generation)return;
    timer=setInterval(()=>{if(gen!==generation)return;const mic=muted?0:micLevel(),out=outputLevel(),at=performance.now();Object.assign(window.stonicAudio,{micLevel:Math.min(1,mic*8),outputLevel:Math.min(1,out*8),level:Math.min(1,(phase==='speaking'?out:mic)*8)});if(out>.008){lastOutputAt=at;if(phase!=='speaking')update('speaking');}else if(phase==='speaking'&&at-lastOutputAt>600)update('listening');if(Date.now()-lastPing>1000&&channel.readyState==='open'){channel.send('ping '+Date.now());lastPing=Date.now();}},40);
  }
  async function compatible(features,micLevel,gen){
    if(!workspace.state().settings.speechModel)throw new Error('Choose a transcription model under AI provider → Voice first.');
    let speakingSince=0,quietSince=0,turn=0,outputLevel=()=>0,boundaryAt=0;update('listening');
    const dataUrl=blob=>new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(blob);});
    async function respond(blob,myTurn){request=new AbortController();try{
      update('thinking');const result=await workspace.api('transcribe',{method:'POST',body:{audio:await dataUrl(blob),mime:blob.type.split(';')[0]},signal:request.signal});if(!result.text?.trim()||myTurn!==turn||gen!==generation)return;transcript('user',result.text);
      const chatId=callChatId;
      const response=await api('voice/turn',{text:result.text,messages:history.slice(-24),sessionId,chatId},request.signal);if(myTurn!==turn||gen!==generation)return;if(response.suppressed||!response.text?.trim()){update('listening');return;}transcript('assistant',response.text);update('speaking');
      if(features.settings.speechEngine==='hermes'||features.settings.speechEngine==='elevenlabs'||features.settings.speechEngine==='stonic'){const spoken=await api('voice/speak',{text:response.text},request.signal);if(myTurn!==turn||gen!==generation)return;if(quiet()||spoken.suppressed){update('listening');return;}audio=new Audio('data:'+spoken.mime+';base64,'+spoken.audio);const source=context.createMediaElementSource(audio);source.connect(context.destination);outputLevel=level(source,'ai');audio.onended=()=>update('listening');await audio.play();
      }else if(features.elevenLabs?.enabled){const spoken=await api('voice/elevenlabs/speak',{text:response.text},request.signal);if(myTurn!==turn||gen!==generation)return;if(quiet()||spoken.suppressed){update('listening');return;}audio=new Audio('data:'+spoken.mime+';base64,'+spoken.audio);const source=context.createMediaElementSource(audio);source.connect(context.destination);outputLevel=level(source,'ai');audio.onended=()=>update('listening');await audio.play();
      }else if(features.settings.ttsModel){const spoken=await api('voice/tts',{text:response.text},request.signal);if(myTurn!==turn||gen!==generation)return;if(quiet()||spoken.suppressed){update('listening');return;}audio=new Audio('data:'+spoken.mime+';base64,'+spoken.audio);const source=context.createMediaElementSource(audio);source.connect(context.destination);outputLevel=level(source,'ai');audio.onended=()=>update('listening');await audio.play();
      }else{const utterance=new SpeechSynthesisUtterance(response.text);const voices=speechSynthesis.getVoices().filter(v=>v.localService);utterance.voice=voices.find(v=>v.name===workspace.state().settings.voice)||voices[0];utterance.onboundary=()=>boundaryAt=performance.now();utterance.onend=()=>update('listening');utterance.onerror=()=>update('listening');speechSynthesis.speak(utterance);}
    }catch(error){if(error.name!=='AbortError'&&gen===generation)event('stonic-voice-error',{message:error.message});}finally{if(phase==='thinking'&&gen===generation)update('listening');}}
    timer=setInterval(()=>{
      if(gen!==generation)return;const energy=micLevel(),t=performance.now();window.stonicAudio.level=phase==='speaking'?Math.min(1,outputLevel()*8+(t-boundaryAt<100?.25:0)):Math.min(1,energy*8);
      if(muted||phase==='speaking'||phase==='thinking'){speakingSince=0;quietSince=0;return;}
      if(energy>.025){quietSince=0;if(!speakingSince)speakingSince=t;if(t-speakingSince>80&&!recording){turn++;request?.abort();audio?.pause();speechSynthesis.cancel();const chunks=[];const recorder=new MediaRecorder(stream);recording=recorder;recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};const current=turn;recorder.onstop=()=>{if(gen===generation&&chunks.length)void respond(new Blob(chunks,{type:recorder.mimeType}),current);};recorder.start();update('listening');}}
      else{speakingSince=0;if(!quietSince)quietSince=t;if(recording&&(t-quietSince>700||recording._started&&t-recording._started>45000)){const r=recording;recording=null;r.stop();}}
      if(recording&&!recording._started)recording._started=t;
    },40);
  }
  async function offlineConversation(features,gen){
    offlineCall=true;await api('voice/offline/session',{sessionId,active:true});if(gen!==generation)return;
    const helper=window.stonicOfflineAudio;if(!helper)throw Error('Local voice capture did not load. Restart Stonic.');
    const processor=context.createScriptProcessor(2048,1,1),source=context.createMediaStreamSource(stream),silent=context.createGain();silent.gain.value=0;source.connect(processor);processor.connect(silent);silent.connect(context.destination);
    const detector=helper.createEndpointDetector({sampleRate:context.sampleRate,pauseMs:650}),current=()=>gen===generation&&active;let inTurn=false,cooldown=0,outputLevel=()=>0;offlineCaptureReset=()=>{detector.reset();cooldown=performance.now()+400;};
    offlineCleanup=()=>{clearOfflinePlayback();processor.onaudioprocess=null;source.disconnect();processor.disconnect();silent.disconnect();detector.reset();};
    async function answer(samples){
      if(!current()||inTurn)return;inTurn=true;request=new AbortController();const signal=request.signal;
      try{update('thinking');const wav=helper.encodeWav(samples,context.sampleRate);let binary='';for(let offset=0;offset<wav.length;offset+=32768)binary+=String.fromCharCode(...wav.subarray(offset,offset+32768));const heard=await api('voice/offline/transcribe',{audio:btoa(binary),mime:'audio/wav',language:features.settings.offlineLanguage||'auto'},signal);if(!current()||signal.aborted)return;
        if(!heard.text?.trim()){if(heard.uncertain)event('stonic-voice-error',{message:'I could not catch that clearly. Please repeat the sentence.'});return;}
        transcript('user',heard.text);const response=await api('voice/turn',{text:heard.text,messages:history.slice(-24),sessionId,chatId:callChatId},signal);if(!current()||signal.aborted)return;
        if(response.suppressed||quiet()||!response.text?.trim())return;transcript('assistant',response.text);
        const spoken=await api('voice/offline/speak',{text:response.text},signal);if(!current()||signal.aborted||spoken.suppressed||quiet())return;
        clearOfflinePlayback();const player=new Audio('data:'+spoken.mime+';base64,'+spoken.audio);audio=player;const speaker=context.createMediaElementSource(player);speaker.connect(context.destination);outputLevel=level(speaker,'ai');const analyser=window.stonicAudio.aiAnalyser;let playbackCurrent=true;
        offlinePlaybackCleanup=()=>{playbackCurrent=false;player.onended=null;player.onerror=null;player.pause();speaker.disconnect();analyser?.disconnect();if(window.stonicAudio.aiAnalyser===analyser)window.stonicAudio.aiAnalyser=null;if(audio===player)audio=null;outputLevel=()=>0;window.stonicAudio.outputLevel=0;};update('speaking');
        player.onended=()=>{if(playbackCurrent&&current()&&audio===player){clearOfflinePlayback();cooldown=performance.now()+400;update('listening');}};
        player.onerror=()=>{if(playbackCurrent&&current()&&audio===player)playbackError(Error('Local voice audio could not play.'),gen,player);};
        try{await player.play();}catch(cause){playbackError(cause,gen,player);}
        window.stonicAudio.outputLevel=Math.min(1,outputLevel()*8);
      }catch(error){if(current()&&error.name!=='AbortError'&&!signal.aborted)event('stonic-voice-error',{message:error.message});}
      finally{inTurn=false;detector.reset();if(current()&&phase==='thinking'&&!offlineManualSpeech)update('listening');}
    }
    processor.onaudioprocess=e=>{if(!current())return;const samples=e.inputBuffer.getChannelData(0),blocked=muted||inTurn||offlineManualSpeech||phase!=='listening'||performance.now()<cooldown;const ready=detector.push(samples,{blocked});if(phase==='speaking'){window.stonicAudio.level=window.stonicAudio.outputLevel=Math.min(1,outputLevel()*8);}if(!blocked){let sum=0;for(const n of samples)sum+=n*n;window.stonicAudio.level=Math.min(1,Math.sqrt(sum/samples.length)*8);}if(ready)void answer(ready);};
    timer=setInterval(()=>{if(current())api('voice/offline/session',{sessionId,active:true}).catch(error=>event('stonic-voice-error',{message:error.message}));},20000);update('listening');
  }
  function interrupt(){request?.abort();speechSynthesis.cancel();if(offlineCall){clearOfflinePlayback();playbackBlocked=false;}if(original){api('voice/original/interrupt',{}).catch(e=>toast(e.message));}else{if(channel?.readyState==='open'){channel.send(JSON.stringify({type:'response.cancel'}));channel.send(JSON.stringify({type:'output_audio_buffer.clear'}));}else audio?.pause();}if(active)update('listening');}
  function toggleMic(){if(!active)return;muted=!muted;for(const track of stream?.getAudioTracks()||[])track.enabled=!muted;update(phase);}
  window.stonicLiveVoice={start,stop,interrupt,toggleMic,retryPlayback,status:()=>({active,phase,muted,playbackBlocked,original,offline:offlineCall})};
  addEventListener('beforeunload',()=>{clearOfflinePlayback();offlineCleanup?.();active=false;stream?.getTracks().forEach(t=>t.stop());pc?.close();});
})();
