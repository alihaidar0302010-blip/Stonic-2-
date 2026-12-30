/* Injected into the hash-verified original renderer, alongside original-workspace.js. */
// Ige is the original 3.1.19 status setter; XT is its snapshot accessor. Using
// this setter preserves the existing status badge and stonic:awareness-status.
const LocalOriginalAwareness=(()=>{
 const bridge=window.__originalBridge;
 let disposed=false,busy=false,timer;
 const apply=value=>{if(value&&typeof value.label==='string'&&['on','off','hold','issue'].includes(value.tone))Ige({tone:value.tone,label:value.label,mood:value.mood||''});return value;};
 async function refresh(){if(disposed||busy)return;busy=true;try{return apply(await bridge.api('features/awareness/status'));}catch{return null;}finally{busy=false;}}
 async function configure(input={}){
  const enabled=input.enabled===true;
  await bridge.api('features/settings',{awareness:enabled},'PATCH');
  try{await bridge.native('settings',{awareness:enabled});}catch{/* Browser mode has no local senses. */}
  await refresh();return{ok:true,running:enabled&&!!bridge.data?.nativeContext};
 }
 const snapshot=()=>bridge.api('features/awareness/snapshot');
 const host=parent!==window?parent:window;
 const stopNative=host.stonicDesktop?.onEvent(event=>{if(event.type==='awareness')void refresh();});
 const update=event=>apply(event.detail);
 host.addEventListener('stonic-awareness-status',update);
 timer=setInterval(()=>void refresh(),5000);void refresh();
 addEventListener('pagehide',()=>{disposed=true;clearInterval(timer);stopNative?.();host.removeEventListener('stonic-awareness-status',update);},{once:true});
 return{refresh,configure,snapshot,status:XT};
})();
window.__originalAwareness=LocalOriginalAwareness;
