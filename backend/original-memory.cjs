// Original memory UI protocol, restricted to the independent workspace's memory core.
async function originalMemory(core,command,input={}){
 const calls={
  status:()=>core.status(),
  // Conversation writes are shared with the live voice and Hermes adapter.
  'append-turns':()=>core.appendTurns(input),
  'session-ended':()=>core.sessionEnded(input),
  'set-busy':()=>{core.setBusy(input.busy===true);return{ok:true};},
  remember:()=>core.remember({...input,source:['user','voice','hermes'].includes(input.source)?input.source:'user'}),
  'bulk-save':()=>{
   const items=Array.isArray(input.items)?input.items.slice(0,200):[],results=[];
   for(const item of items){
    if(!item||typeof item!=='object')continue;
    const text=String(item.text??item.text_original??item.content??'').trim();if(!text)continue;
    const id=Number(item.id);
    if(Number.isSafeInteger(id)&&id>0){
     const detail=core.memoryDetail(id);if(!detail?.ok)continue;
     const updated=core.updateMemory(id,{text,type:item.type,triggers:item.triggers});
     if(updated.ok&&'pinned'in item)core.setPinned(id,item.pinned===true);
     results.push(updated);
    }else results.push(core.remember({text,type:item.type,pin:item.pinned===true,triggers:item.triggers,source:'user'}));
   }
   return{ok:results.every(item=>item?.ok!==false),saved:results.filter(item=>item?.ok).length,results};
  },
  'forget-query':()=>core.forgetByQuery(input),
  'follow-up':()=>core.followUp(input),
  recall:()=>core.recall(input),
  'recall-pack':()=>core.recallPack(input),
  'recall-finish':()=>core.recallFinish(input),
  'recall-usage':()=>core.recallUsage(input),
  context:()=>core.contextBlock(input),
  due:()=>core.dueIntentions(input),
  list:()=>core.listMemories(input),detail:()=>core.memoryDetail(Number(input.id)),
  update:()=>core.updateMemory(Number(input.id),input.patch||{}),pin:()=>core.setPinned(Number(input.id),input.pinned===true),
  forget:()=>core.forgetMemory(Number(input.id),{hard:input.hard===true}),intentions:()=>core.listIntentions(input),
  'intention-add':()=>core.addIntention(input),'intention-resolve':()=>core.resolveIntention(Number(input.id),input.status),
  sessions:()=>core.listSessions(input),'session-turns':()=>core.sessionTurns(String(input.sessionKey||''),input),
  'set-paused':()=>core.setPaused(input.paused===true),'set-digest':()=>core.setDigestEnabled(input.enabled===true),
  'character-event':()=>core.characterEvent(input),'character-events':()=>core.characterEvents(input),
  // Stonic's Memory Core calls its configured provider directly. The old
  // renderer relay must not replace that provider or disable automatic memory.
  'llm-ready':()=>({ok:true,ready:core.status().digest?.hasModel===true}),
  'llm-reply':()=>({ok:false,reason:'direct_provider',message:'Memory summarization uses Stonic’s configured provider directly.'}),
  backup:()=>core.backup(),export:()=>({ok:true,data:core.store?.exportAll?.()||null})
 };
 if(!Object.hasOwn(calls,command)){const error=new Error('Unknown memory UI command.');error.status=400;throw error;}
 return calls[command]();
}
module.exports={originalMemory};
