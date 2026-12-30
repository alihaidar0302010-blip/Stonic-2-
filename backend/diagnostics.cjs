'use strict';
function createDiagnostics({now=Date.now,capacity=180}={}){
 const recent=[];
 const names=new Set(['queue','first-token','brain','recall','voice-answer','speech','transcription','image-read','backup','task']);
 function record(phase,ms,outcome='ok'){
  if(!names.has(phase)||!Number.isFinite(ms)||ms<0)return;
  recent.push({phase,ms:Math.round(ms),at:new Date(now()).toISOString(),outcome:outcome==='ok'?'ok':'error'});
  if(recent.length>capacity)recent.splice(0,recent.length-capacity);
 }
 function begin(phase){const start=performance.now();let done=false;return outcome=>{if(!done){done=true;record(phase,performance.now()-start,outcome);}};}
 async function measure(phase,fn){const end=begin(phase);try{const result=await fn();end();return result;}catch(error){end('error');throw error;}}
 function status(health=[],activity={}){return{stages:[...names].map(name=>{const rows=recent.filter(r=>r.phase===name),times=rows.map(r=>r.ms).sort((a,b)=>a-b);return{name,count:rows.length,lastMs:rows.at(-1)?.ms??null,averageMs:times.length?Math.round(times.reduce((a,b)=>a+b,0)/times.length):null,p95Ms:times.length?times[Math.ceil(times.length*.95)-1]:null};}),health,recent:recent.slice(-25),activity,note:'Durations are measured locally for this app session. No prompts, audio, images or credentials are stored here.'};}
 return{record,begin,measure,status};
}
module.exports={createDiagnostics};
