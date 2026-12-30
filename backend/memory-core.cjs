const path=require('node:path');
const {MemoryService}=require('./memory/service');

function createMemoryCore({dataDir,complete,getSettings,emit=()=>{},now=()=>Date.now()}){
  const core=new MemoryService({baseDir:path.join(dataDir,'memory-core'),ownerKey:'local',enabled:true,now});
  core.init();
  core.on('changed',event=>emit('memory.changed',event));
  let timer=null;
  function configure(){
    const settings=getSettings();
    core.setDigestEnabled(settings.autoMemory===true&&settings.memoryDigestEnabled!==false);
    core.setLlm(settings.autoMemory===true&&settings.memoryDigestEnabled!==false?async request=>{
      const response=await complete([{role:'system',content:request.system},{role:'user',content:request.user}],{maxTokens:request.maxOutputTokens||2048,toolsEnabled:false,shareMemory:false,shareNotes:false});
      return{text:response.content,costUsd:0};
    }:null);
  }
  configure();
  const tick=async()=>{try{await core.tick();}catch(error){emit('memory.error',{message:error.message});}};
  timer=setInterval(tick,15000);timer.unref();
  function append({channel='hermes',sessionId,messages,characterId}){
    if(getSettings().autoMemory!==true)return;
    return core.appendTurns({channel,sessionId,characterId,turns:messages.map(message=>({speaker:message.role==='assistant'?'assistant':'user',text:message.content,sourceRef:message.id,ts:message.createdAt?Date.parse(message.createdAt):now()}))});
  }
  async function recall(question,{semantic=false,characterId,sessionId,channel='hermes',kinds}={}){
    if(sessionId)return core.recall({query:question,mind:'hermes',characterId,channel,sessionId,kinds:['turn','episode'],k:8});
    if(semantic){const pack=core.recallPack({question,characterId,channel:'hermes',sessionId:'local-recall'});if(pack.agent){try{const response=await complete([{role:'system',content:pack.system},{role:'user',content:pack.user}],{maxTokens:pack.maxOutputTokens,toolsEnabled:false,shareMemory:false,shareNotes:false});return core.recallFinish({id:pack.id,text:response.content});}catch(error){core.recallFinish({id:pack.id,failed:true});throw error;}}}
    return core.recall({query:question,mind:'hermes',characterId,k:20,...(kinds?{kinds}:{})});
  }
  return{core,configure,append,recall,tick,status:()=>core.status(),close(){clearInterval(timer);core.shutdown();}};
}
module.exports={createMemoryCore};
