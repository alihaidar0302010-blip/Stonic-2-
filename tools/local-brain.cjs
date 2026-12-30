'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {createLocalBrain,ARTIFACT}=require('../backend/local-brain.cjs');
const root=path.resolve(__dirname,'..'),dataDir=path.join(root,'data','workspace');
let threads=3;const brain=createLocalBrain({root,dataDir,getSettings:()=>({localBrainThreads:threads})});
const command=process.argv[2]||'status';
async function benchmark(){
 const report={at:new Date().toISOString(),model:ARTIFACT,runtime:'llama.cpp b12110 · CPU only',contextTokens:2048,cases:[]};
 const folder=path.join(root,'data','benchmarks');await fs.mkdir(folder,{recursive:true});
 const save=()=>fs.writeFile(path.join(folder,'offline-brain-20261106.json'),JSON.stringify(report,null,2));
 const cases=[
  {name:'arithmetic',messages:[{role:'user',content:'What is 17 times 23? Answer in one sentence.'}],check:text=>/391/.test(text)},
  {name:'short explanation',messages:[{role:'user',content:'Explain in two short sentences why caching helps a computer.'}],check:text=>text.length>30},
  {name:'recent recall',messages:[{role:'user',content:'My project code is Cedar42.'},{role:'assistant',content:'Understood.'},{role:'user',content:'What is my project code? Answer briefly.'}],check:text=>/Cedar\s*42/i.test(text)},
  {name:'Urdu',messages:[{role:'user',content:'اردو میں ایک مختصر سلام کہیں۔'}],check:text=>/[\u0600-\u06ff]/.test(text)}
 ];
 for(const count of [2,3,4]){
  await brain.stop();threads=count;const began=Date.now();await brain.start();const loadMs=Date.now()-began;
  for(const item of cases){
   const result=await brain.complete(item.messages,{system:'You are Stonic, a concise offline assistant. Answer directly in the user’s language.',maxTokens:64,calculator:false});
   const record={threads:count,name:item.name,loadMs,content:result.content,passed:item.check(result.content),usage:result.usage,finishReason:result.finishReason,...result.performance};
   report.cases.push(record);await save();console.log(JSON.stringify(record));
  }
 }
 await brain.stop();threads=3;await brain.start();
 const warm=await brain.complete([{role:'user',content:'Say hello in one short sentence.'}],{system:'You are Stonic, a concise offline assistant.',maxTokens:64});
 report.selectedThreads=3;report.warmCheck={text:warm.content,...warm.performance};report.status=brain.status();await save();
 console.log('Benchmark saved. Balanced 3-thread runner remains loaded.');
}
(async()=>{if(command==='benchmark')await benchmark();else if(command==='start')console.log(JSON.stringify(await brain.start(),null,2));else if(command==='stop')console.log(JSON.stringify(await brain.stop(),null,2));else if(command==='status')console.log(JSON.stringify(brain.status(),null,2));else throw Error('Use status, start, stop or benchmark.');})().catch(error=>{console.error(error.message);process.exitCode=1;});
