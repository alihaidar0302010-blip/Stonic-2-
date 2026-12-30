'use strict';
// Uses the installed Qwen model and real bundled Hermes, with an isolated profile.
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
(async()=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-connected-brain-')),folder=path.join(dataDir,'workspace');await fs.mkdir(folder);await fs.writeFile(path.join(folder,'input.txt'),'A red test sedan has four wheels and two front seats.');let externalModelAttempts=0;
 const app=require('../preview.cjs').createPreviewServer({dataDir,fetchImpl:async()=>{externalModelAttempts++;throw Error('External model access blocked by smoke test');}});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
 const api=async(route,method='GET',body)=>{const response=await fetch('http://127.0.0.1:'+app.server.address().port+'/api/'+route,{method,headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(180000)});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
 const at=Date.now(),report={at:new Date().toISOString(),profile:'isolated temporary profile; installed model; no provider credentials',checks:[]};
 try{
  await api('features/local-brain/configure','POST',{brainMode:'offline',threads:3,maxTokens:96});
  await api('features/settings','PATCH',{workspacePath:folder,taskEngine:'hermes',autoMemory:true});
  const chat=await api('chat','POST',{message:'My project code is Cedar42. Acknowledge briefly.'});
  const spoken=await api('features/voice/turn','POST',{chatId:chat.chatId,text:'What is my project code? Reply briefly.'});assert.match(spoken.text,/Cedar\s*42/i);report.checks.push({name:'real local voice brain sees typed chat context',passed:true});
  const started=await api('features/agents','POST',{owner:'stonic',chatId:chat.chatId,prompt:'Read "input.txt" and summarize it in one sentence.'});assert.equal(started.run.engine,'hermes');
  let run;const deadline=Date.now()+180000;while(Date.now()<deadline){const status=await api('features/status');run=status.runs.find(r=>r.id===started.run.id);if(run.status==='awaiting_approval'){assert.equal(run.approval.name,'read_file');assert.equal(run.approval.args.path,'input.txt');await api('features/agents/review','POST',{id:run.id,approvalId:run.approval.id,allow:true});}if(['done','error','stopped'].includes(run.status))break;await new Promise(r=>setTimeout(r,100));}
  assert.equal(run?.status,'done',run?.error||'Hermes did not finish');assert.match(run.result,/sedan|wheels/i);assert.equal(run.history.length,1);assert.equal(run.history[0].name,'read_file');
  report.checks.push({name:'real Hermes with installed local brain reads and summarizes after approval',passed:true,engine:run.engine,model:run.model,nativeToolsDiscovered:run.nativeTools?.length||0});
  const latest=JSON.parse(await fs.readFile(path.join(dataDir,'workspace.json'),'utf8'));assert.ok(latest.chats.find(c=>c.id===chat.chatId).messages.some(m=>m.taskRunId===run.id));report.checks.push({name:'Hermes result linked to the original conversation',passed:true});
  assert.equal(externalModelAttempts,0);report.externalModelAttempts=externalModelAttempts;report.passed=true;report.elapsedMs=Date.now()-at;
  await fs.mkdir(path.join(root,'data','validation'),{recursive:true});await fs.writeFile(path.join(root,'data','validation','connected-brain-smoke-20261106.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{await app.workspace.close();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));await app.workspace.flush();}
})().catch(error=>{console.error(error);process.exitCode=1;});
