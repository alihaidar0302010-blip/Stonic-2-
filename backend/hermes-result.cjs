'use strict';
const EMPTY_MESSAGE='The task model returned no usable answer. Task completion was not confirmed. Retry the task or check its selected model in AI Engine.';
function emptyTerminal(value){const text=String(value||'').trim();return!text||text==='(empty)'||/^(?:⚠️\s*)?No reply:\s*the model returned empty content\b/i.test(text);}
function repairLegacyRun(run){
 if(run?.engine!=='hermes'||run.status!=='done'||!emptyTerminal(run.result))return false;
 run.statusRepair={previousStatus:'done',reason:'hermes_empty_terminal',repairedAt:new Date().toISOString()};
 run.status='error';run.error=EMPTY_MESSAGE;run.errorCode='hermes_empty_response';return true;
}
module.exports={EMPTY_MESSAGE,emptyTerminal,repairLegacyRun};
