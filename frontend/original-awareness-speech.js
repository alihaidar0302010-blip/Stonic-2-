/* Proactive replies use the same speaker as chat, after fresh quiet checks. */
(() => {
  let checking=false,owned=false,startingSpeech=false,closed=false,epoch=0,chatPending=false,userSpeaking=false,monitor=null,checkingMonitor=false;
  const seen=new Set(),allowedReasons=new Set(['','rest']);
  const speech=()=>window.stonicChatSpeech;
  const call=()=>window.stonicLiveVoice?.status();
  const ownedSpeech=()=>owned&&speech()?.status().source==='awareness';
  function localQuiet({during=false}={}){
    const state=speech()?.status();
    if(state?.quiet||closed||chatPending||userSpeaking||call()?.active||!state||state.enabled===false||document.querySelector('.lock-overlay'))return false;
    return during&&ownedSpeech()||!['preparing','speaking','ready'].includes(state.phase);
  }
  function permitted(value,{during=false}={}){
    return value?.enabled===true&&value.running===true&&(allowedReasons.has(value.reason||'')||(during&&ownedSpeech()&&value.reason==='voice'));
  }
  function cancel(){epoch++;if(ownedSpeech())speech().stop();owned=false;clearInterval(monitor);monitor=null;}
  async function checkDuring(){
    if(checkingMonitor||!owned)return;
    if(!ownedSpeech()||speech().status().phase==='ready'){cancel();return;}
    if(!localQuiet({during:true})){cancel();return;}
    checkingMonitor=true;
    try{
      const value=await workspace.api('features/awareness/status');
      if(owned&&(!permitted(value,{during:true})||!localQuiet({during:true})))cancel();
    }catch{cancel();}finally{checkingMonitor=false;}
  }
  async function receive(item){
    if(checking||owned||!item||item.speak!==true||!['gemini','local'].includes(item.source)||typeof item.text!=='string'||!item.text.trim()||!Number.isFinite(item.at)||Date.now()-item.at>10000||item.at>Date.now()+1000||!localQuiet())return;
    const key=item.at+'|'+item.text;if(seen.has(key))return;seen.add(key);if(seen.size>80)seen.delete(seen.values().next().value);
    const version=epoch;checking=true;
    try{
      // Read saved permissions as well as live local-sense status. Permission
      // changes and lock/call signals may have arrived since Gemini answered.
      const current=await workspace.api('features/status'),settings=current.settings||{};
      if(settings.awareness!==true||settings.proactive!==true||settings.shareDesktopContext!==true||current.lock?.locked)return;
      const value=await workspace.api('features/awareness/status');
      if(version!==epoch||Date.now()-item.at>10000||!permitted(value)||!localQuiet())return;
      owned=true;monitor=setInterval(()=>void checkDuring(),750);
      try{startingSpeech=true;const speaking=speech().speak(item.text.trim().slice(0,600),{automatic:true,source:'awareness'});startingSpeech=false;await speaking;}
      finally{owned=false;clearInterval(monitor);monitor=null;}
    }catch{/* A disconnected, locked or unavailable voice stays quiet. */}
    finally{checking=false;}
  }
  addEventListener('stonic-feature-event',event=>{
    const value=event.detail;
    if(value?.type==='awareness.suggestion')void receive(value.data);
    if(value?.type==='assistant.quiet'&&value.data?.active)cancel();
    if(value?.type==='lock.changed'&&value.data?.status?.locked)cancel();
    if(value?.type==='awareness.status'&&!permitted(value.data,{during:true}))cancel();
  });
  addEventListener('stonic-chat-start',()=>{chatPending=true;cancel();});
  addEventListener('stonic-chat-finished',()=>{chatPending=false;});
  addEventListener('stonic-user-speaking',event=>{userSpeaking=event.detail?.speaking===true;if(userSpeaking)cancel();});
  addEventListener('stonic-voice',event=>{if(event.detail?.source!=='chat'&&event.detail?.active)cancel();});
  addEventListener('stonic-chat-speech',()=>{if(owned&&!startingSpeech&&!ownedSpeech())cancel();});
  addEventListener('pagehide',()=>{closed=true;cancel();},{once:true});
})();
