'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{DatabaseSync}=require('node:sqlite');
const {createAgentTools}=require('../backend/agent-tools.cjs'),{createMemoryCore}=require('../backend/memory-core.cjs');
test('real bundled Hermes uses native tools only after review, saves sessions, and shares Stonic Memory Core', {timeout:120000},async t=>{
 const root=path.resolve(__dirname,'..'),dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-hermes-native-')),input=path.join(dataDir,'input.txt'),blocked=path.join(dataDir,'declined.txt');await fs.writeFile(input,'NATIVE_HERMES_VERIFIED_FIXTURE');
 const runs=[],settings={taskEngine:'hermes',offlineBrain:true,workspacePath:dataDir,autoMemory:true,shareMemory:true};let calls=0;
 const memory=createMemoryCore({dataDir,getSettings:()=>({...settings,memoryDigestEnabled:false}),complete:async()=>{throw Error('No cloud digestion');}});
 const agents=createAgentTools({root,dataDir,getSettings:()=>settings,getModel:()=> 'fixture-local',getRuns:()=>runs,emit:()=>{},save:async()=>{},memoryBridge:{core:memory.core,getSettings:()=>settings},complete:async(messages,options)=>{
  calls++;assert.ok(options.tools.some(tool=>tool.function.name==='hermes_read_file'));
  if(calls<=2){const name=calls===1?'hermes_write_file':'hermes_read_file',args=calls===1?{path:blocked,content:'MUST NOT WRITE'}:{path:input};return{message:{role:'assistant',content:null,tool_calls:[{id:'call-'+calls,type:'function',function:{name,arguments:JSON.stringify(args)}}]}};}
  assert.match(messages.filter(m=>m.role==='tool').at(-1).content,/NATIVE_HERMES_VERIFIED_FIXTURE/);return{message:{role:'assistant',content:'Verified native file read completed after approval.'}};
 }});
 t.after(async()=>{await agents.close();memory.close();});
 const wait=async check=>{const end=Date.now()+90000;while(Date.now()<end){if(check())return;const run=runs[0];if(run?.status==='error')throw Error(run.error+' Reason: '+run.errorReason+' Provider calls: '+calls+' Native tools: '+run.nativeTools?.length);await new Promise(r=>setTimeout(r,40));}throw Error('Hermes test timed out: '+runs[0]?.status);};
 const run=await agents.start({owner:'stonic',prompt:'Fixture: propose writing a file, then read the input file.'});assert.equal(run.engine,'hermes');
 await wait(()=>run.status==='awaiting_approval');assert.equal(run.approval.name,'hermes_write_file');assert.equal(run.history.length,0);await assert.rejects(fs.access(blocked));
 agents.decide(run.id,run.approval.id,false);await wait(()=>run.status==='awaiting_approval'&&run.approval.name==='hermes_read_file');assert.match(run.history[0].result.error,/declined/);await assert.rejects(fs.access(blocked));
 agents.decide(run.id,run.approval.id,true);await wait(()=>run.status==='done');assert.match(JSON.stringify(run.history[1].result),/NATIVE_HERMES_VERIFIED_FIXTURE/);await assert.rejects(fs.access(blocked));assert.ok(run.nativeTools.includes('hermes_read_file'));
 const db=new DatabaseSync(path.join(dataDir,'hermes-agent','state.db'),{readOnly:true});try{assert.ok(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n>0);}finally{db.close();}
 const count=memory.core.status();assert.ok(count.ready);const memdb=new DatabaseSync(path.join(dataDir,'memory-core','memory.db'),{readOnly:true});try{assert.ok(memdb.prepare('SELECT COUNT(*) AS n FROM turns').get().n>0,'Hermes should sync task turns to Memory Core');}finally{memdb.close();}
});
