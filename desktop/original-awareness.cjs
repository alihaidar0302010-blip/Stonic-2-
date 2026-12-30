'use strict';
const path=require('node:path');
const {normalizeNativeSnapshot}=require('../backend/original-awareness.cjs');

// Reuse the preserved free, local manager instead of a new PowerShell process
// every poll. Loading/configuring this adapter while disabled starts nothing.
function createOriginalAwareness({root,userDataDir,sendContext=async()=>{},emit=()=>{},loadManager}={}){
  let manager=null,enabled=false,closed=false,pending=null,sending=null,generation=0,screenAwake=false,voice={active:false,phase:'idle'};
  const off=()=>({ok:true,running:false,focusWatcher:false});
  function safeSnapshot(event={}){
    if(!enabled||!manager)return{...off(),active:null,idleSeconds:0,digest:[]};
    if(typeof event.screenAwake==='boolean')screenAwake=event.screenAwake;
    const raw=manager.snapshot();
    const snapshot=normalizeNativeSnapshot({originalSnapshot:{...raw,screenAwake,voice,
      entries:manager.timeline?.toJSON?.()||[]},event:event.type},Date.now());
    return{...snapshot,digest:raw.digest||[],today:raw.today||null,recentDays:raw.recentDays||[]};
  }
  async function drain(){
    if(sending)return sending;
    sending=(async()=>{while(pending&&!closed){const next=pending;pending=null;if(next.generation!==generation)continue;try{await sendContext(next.input);}catch{/* next tick retries; no unbounded queue */}}})();
    try{await sending;}finally{sending=null;}
  }
  function relay(event={}){
    if(!enabled||closed)return;
    const snapshot=safeSnapshot(event);
    const powerEvent=['lock','unlock','suspend','sleep','wake','back','focus'].includes(event.type)?event.type:'tick';
    pending={generation,input:{event:powerEvent,originalSnapshot:snapshot,app:snapshot.active?.app||'',title:snapshot.active?.title||'',idleSeconds:snapshot.idleSeconds}};
    emit({type:powerEvent,at:Date.now(),status:manager.status(),snapshot});
    void drain();
  }
  function configure(input={}){
    const next=typeof input==='boolean'?input:input.enabled===true;
    if(closed)return off();
    if(next===enabled)return status();
    generation++;pending=null;screenAwake=false;
    if(!next){enabled=false;manager?.configure({enabled:false});emit({type:'stopped',at:Date.now(),status:off()});return off();}
    if(!manager){
      const Manager=loadManager?loadManager():require(path.join(root,'reference/original/electron/services/awareness-manager.js')).AwarenessManager;
      manager=new Manager({userDataDir});
      // The original manager emits local focus/power/tick signals and applies
      // its private-window, Stonic-window, lock, and enabled-state checks to capture.
      manager.setWindow({isDestroyed:()=>closed,webContents:{isDestroyed:()=>closed,send(channel,event){if(channel==='awareness:event')relay(event);}}});
    }
    enabled=true;
    try{manager.configure({enabled:true});relay({type:'tick'});return status();}
    catch(error){enabled=false;manager.stop?.();throw error;}
  }
  function status(){return enabled&&manager?manager.status():off();}
  function setVoiceState(input={}){
    const next={active:input.active===true,phase:['idle','listening','thinking','preparing','speaking','connecting','error'].includes(input.phase)?input.phase:'idle'};
    if(next.active===voice.active&&next.phase===voice.phase)return;
    voice=next;if(enabled)relay({type:'tick'});
  }
  async function captureScreen(){if(closed||!enabled||!manager)return{ok:false,error:'awareness_off'};return manager.captureScreen();}
  return{configure,status,setVoiceState,snapshot:()=>safeSnapshot(),captureScreen,async close(){if(closed)return;enabled=false;generation++;pending=null;manager?.stop();manager?.killWatcherSync?.();closed=true;await sending;}};
}
module.exports={createOriginalAwareness};
