'use strict';
const terminal=new Set(['error','stopped','interrupted']);
function isFailure(value){return !!(value&&typeof value==='object'&&(value.error||value.ok===false||value.timedOut===true||typeof value.exitCode==='number'&&value.exitCode!==0||['error','failed'].includes(value.status)));}
function safeClone(value){return value==null?value:JSON.parse(JSON.stringify(value));}
function verifiedHistory(run){return(run.history||[]).filter(item=>item.result!=null&&!isFailure(item.result)).slice(-24).map(item=>safeClone(item));}
function parseRecoveryCommand(text){const command=require('./command-intent.cjs').normalizeCommand(text);const match=command.match(/^(resume|retry|continue)(?: the| my)?(?: (?:last|failed|interrupted|stopped))? task(?: ([a-f0-9-]{36}))?[.!?]?$/i);return match?{action:match[1].toLowerCase(),id:match[2]||null}:null;}
function recoveryInfo(run){
 const available=terminal.has(run?.status),pending=run?.recovery?.pendingAction||run?.approval||null,uncertain=run?.inFlight||run?.recovery?.uncertainAction||null;
 return{available,completedActions:verifiedHistory(run||{}).length,pendingAction:pending?{name:pending.name,args:safeClone(pending.args)}:null,uncertainAction:uncertain?{name:uncertain.name,args:safeClone(uncertain.args)}:null,requiresAcknowledgement:!!uncertain,message:!available?'This task is not available for recovery.':uncertain?'The app stopped during an action. Its outcome is unknown. Check its effects before retrying; a new approval will still be required.':'Continue from recorded successful actions. Unfinished actions need a new approval.'};
}
function recoverInterruptedRuns(runs,now=()=>new Date().toISOString()){
 let changed=0;for(const run of runs||[])if(['running','queued','awaiting_approval'].includes(run.status)){
  run.recovery={...(run.recovery||{}),interruptedAt:now(),previousStatus:run.status,...(run.approval?{pendingAction:{name:run.approval.name,args:safeClone(run.approval.args)}}:{}),...(run.inFlight?{uncertainAction:safeClone(run.inFlight)}:{})};
  run.status='interrupted';run.error=run.inFlight?'Stonic restarted during an action; its outcome must be checked before retrying.':'Stonic restarted before task completion. Use Resume safely to continue with a new review.';run.approval=null;changed++;
 }return changed;
}
function recoveryInput(run,{acknowledgeUncertain=false}={}){
 const info=recoveryInfo(run);if(!info.available)throw Error('Only an interrupted, stopped or failed task can be recovered.');
 if(info.requiresAcknowledgement&&acknowledgeUncertain!==true)throw Object.assign(Error(info.message),{code:'task_recovery_uncertain',status:409});
 const history=verifiedHistory(run);
 return{prompt:run.prompt,agent:run.agent,owner:run.owner,chatId:run.chatId,context:run.referenceContext||'',recoveryHistory:history,recoveredFrom:run.id,recoveryAttempts:(run.recoveryAttempts||0)+1,recoveryNote:'Recovery of task '+run.id+'. Recorded successful actions are reference evidence and must not be repeated. Continue only unfinished work. Every proposed tool action requires fresh review.'+(info.requiresAcknowledgement?' A prior action has an uncertain outcome: the user has acknowledged checking its effects. Do not claim it succeeded.':'')};
}
function withRecoveryHistory(messages,history){
 if(!history?.length)return messages;
 const source=Array.isArray(messages)?messages:[],firstUser=source.findIndex(item=>item.role==='user');if(firstUser<0)return source;
 const inserted=[];for(const [index,item]of history.entries()){
  if(item.result==null||isFailure(item.result))continue;const id='recovered_'+index+'_'+String(item.at||'').replace(/\W/g,'');
  if(source.some(message=>message.tool_call_id===id))continue;
  inserted.push({role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name:item.name,arguments:JSON.stringify(item.args||{})}}]},{role:'tool',tool_call_id:id,content:JSON.stringify(item.result)});
 }
 return[...source.slice(0,firstUser+1),...inserted,...source.slice(firstUser+1)];
}
function toolMayMutate(name,args={}){const base=String(name).replace(/^hermes_/,'');if(['read_file','list_files','search_files','system_info','clipboard_read','search_notes','search_memory','task_status','integration_status','api_catalog','breed_health'].includes(base))return false;if(['skill','visual','reminder','whatsapp','dograh'].includes(base)&&['list','read','resources','resource','status','messages'].includes(args.action))return false;if(base==='browser'&&['snapshot','get_html','query','extract','screenshot','get_cookies','get_storage','get_console','get_errors','tabs'].includes(args.action))return false;return true;}
function completionEvidence(run){const history=run.history||[],successful=history.filter(item=>item.name!=='hermes_mcp_connect'&&item.result!=null&&!isFailure(item.result)),last=history.at(-1);return{checkedAt:new Date().toISOString(),successfulActions:successful.length,failedActions:history.filter(item=>isFailure(item.result)).length,basis:successful.length?'recorded-tool-results':'model-response-only',...(last&&isFailure(last.result)?{failed:true}:{})};}
module.exports={parseRecoveryCommand,recoveryInfo,recoverInterruptedRuns,recoveryInput,withRecoveryHistory,completionEvidence,verifiedHistory,toolMayMutate};
