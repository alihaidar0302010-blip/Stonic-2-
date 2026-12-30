'use strict';
const NAMES=['Alice','Bob','Carol','Dave'];
const terminal=new Set(['done','error','stopped','interrupted']);
function createOriginalTown({getRuns,startTask,stopTask,saveBinding=async()=>{},providerStatus=()=>({}),isLocked=()=>false,subscribe=()=>()=>{}}){
  let active=false,sequence=0,closed=false,phase='idle';
  const events=[],bindings=new Map(),requests=new Map();
  const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
  const text=(value,max=20000)=>typeof value==='string'?value.slice(0,max):'';
  function guard(){if(closed)fail('Agent Town is closed.',409);if(isLocked())fail('Unlock Stonic to use Agent Town.',423);}
  function event(name,payload){events.push({type:'event',event:name,payload,seq:++sequence});if(events.length>160)events.shift();}
  function changed(run){
    const binding=bindings.get(run?.id);if(!binding)return;
    const {runId,sessionKey}=binding;
    if(binding.status===run.status)return;
    binding.status=run.status;
    event('stonic-review',{runId,waiting:run.status==='awaiting_approval'});
    if(run.status==='awaiting_approval')event('agent',{runId,sessionKey,stream:'tool',data:{name:'Review required',output:'Open Stonic task reviews to approve or decline the proposed action.'}});
    if(!terminal.has(run.status))return;
    const state=run.status==='done'?'final':run.status==='error'?'error':'aborted';
    event('agent',{runId,sessionKey,stream:'lifecycle',data:{phase:state==='error'?'error':'end'}});
    event('chat',{runId,sessionKey,state,...(state==='final'?{message:{content:[{type:'text',text:text(run.result,32000)||'The task finished. Review its result in Stonic.'}]}}:state==='error'?{error:'The task could not finish. Review its details in Stonic.'}:{})});
  }
  const detach=subscribe(value=>{if(value.type==='agent.changed')changed(value.data?.run);});
  for(const run of getRuns().slice(0,160)){if(run.town&&typeof run.town.sessionKey==='string'&&run.town.sessionKey.length<=240&&NAMES.includes(run.agent)){bindings.set(run.id,{runId:run.id,sessionKey:run.town.sessionKey,agent:run.agent,createdAt:run.createdAt,status:'restored'});if(run.status==='interrupted'||run.status==='awaiting_approval')changed(run);}}
  function status(){return{state:phase,url:'/__town/',source:'original-bundled',provider:'stonic-tasks',version:'0.4.1'};}
  async function rpc(input){
    guard();if(!active)fail('Open Agent Town first.',409);
    const frame=input?.frame;if(frame?.type!=='req'||typeof frame.id!=='string'||frame.id.length>160)fail('Invalid Agent Town request.');
    const p=frame.params||{},id=frame.id;
    const ok=payload=>({type:'res',id,ok:true,payload});
    if(frame.method==='connect')return ok({type:'hello-ok',scopes:['operator.read','operator.write']});
    if(frame.method==='models.list'){const provider=providerStatus();return ok({models:provider.model?[{id:provider.model,provider:'stonic'}]:[]});}
    if(frame.method==='sessions.list'){const sessions=new Map();for(const run of getRuns()){const b=bindings.get(run.id);if(b&&!sessions.has(b.sessionKey))sessions.set(b.sessionKey,{key:b.sessionKey,label:b.agent,model:run.model||providerStatus().model,modelProvider:'stonic',updatedAt:run.finishedAt||b.createdAt});}return ok({sessions:[...sessions.values()].slice(0,80)});}
    if(frame.method==='sessions.preview')return ok({previews:(Array.isArray(p.keys)?p.keys:[]).slice(0,20).map(key=>({key,status:'ok',items:getRuns().filter(run=>bindings.get(run.id)?.sessionKey===key).slice(0,20).reverse().flatMap(run=>[{role:'user',text:text(run.prompt,2000)},...(run.status==='done'?[{role:'assistant',text:text(run.result,2000)}]:[])])}))});
    if(frame.method==='chat.abort'){
      const binding=bindings.get(p.runId);if(!binding||binding.sessionKey!==p.sessionKey)fail('That town task was not found.',404);
      await stopTask(binding.runId);return ok({});
    }
    if(frame.method!=='chat.send')fail('Unknown Agent Town request.');
    if(typeof p.message!=='string'||!p.message.trim()||p.message.length>20000||typeof p.sessionKey!=='string'||p.sessionKey.length>240)fail('Enter a task up to 20,000 characters.');
    if(!NAMES.includes(p.seatLabel))fail('Assign this seat to Alice, Bob, Carol or Dave in Agent Town settings.');
    const requestKey=text(p.idempotencyKey,160)||id;
    if(requests.has(requestKey)){const previous=requests.get(requestKey);if(previous.message!==p.message||previous.sessionKey!==p.sessionKey||previous.agent!==p.seatLabel)fail('That request identifier belongs to another task.',409);return ok(await previous.promise);}
    const record={message:p.message,sessionKey:p.sessionKey,agent:p.seatLabel};
    const promise=(async()=>{const run=await startTask({prompt:p.message,agent:p.seatLabel});if(!run?.id)fail('Stonic did not return a task.',502);record.runId=run.id;try{guard();}catch(error){await stopTask(run.id);throw error;}const binding={runId:run.id,sessionKey:p.sessionKey,agent:p.seatLabel,createdAt:run.createdAt,status:'queued'};bindings.set(run.id,binding);event('agent',{runId:run.id,sessionKey:p.sessionKey,stream:'lifecycle',data:{phase:'start'}});await saveBinding(run,{sessionKey:p.sessionKey});changed(run);if(bindings.size>160){const old=[...bindings.values()].find(value=>terminal.has(value.status));if(old)bindings.delete(old.runId);}return{runId:run.id,status:'accepted'};})();
    record.promise=promise;requests.set(requestKey,record);if(requests.size>160)requests.delete(requests.keys().next().value);
    try{return ok(await promise);}catch(error){if(!record.runId&&requests.get(requestKey)===record)requests.delete(requestKey);throw error;}
  }
  return{status,start(){guard();active=true;phase='ready';return status();},stop(){guard();active=false;phase='stopped';return status();},rpc,
    poll(cursor){guard();return{cursor:sequence,events:events.filter(value=>value.seq>Number(cursor||0))};},
    discover(){guard();const provider=providerStatus();return{agents:NAMES.map(name=>({id:name,name,description:'Stonic task worker',model:provider.model||'',provider:'stonic'}))};},
    close(){closed=true;detach();events.length=0;bindings.clear();requests.clear();}};
}
module.exports={createOriginalTown};
