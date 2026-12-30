'use strict';
// Real local planning/execution in a disposable workspace. No owner profile,
// browser sites, messages, phone calls or external model credentials are used.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
(async()=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-real-tool-smoke-')),folder=path.join(dataDir,'workspace');await fs.mkdir(folder);let externalRequests=0;
 const app=require('../preview.cjs').createPreviewServer({dataDir,fetchImpl:async()=>{externalRequests++;throw Error('External provider access is blocked in this test');}});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+app.server.address().port,report={at:new Date().toISOString(),cases:[]};
 const fixtureServer=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<html><body><h1>Local research fixture</h1><p>Cedar42</p></body></html>');});await new Promise(r=>fixtureServer.listen(0,'127.0.0.1',r));const fixtureUrl='http://127.0.0.1:'+fixtureServer.address().port+'/';
 const api=async(route,body,method=body===undefined?'GET':'POST')=>{const response=await fetch(origin+'/api/'+route,{method,headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await response.json();if(!response.ok)throw Error(route+': '+result.error);return result;};
 const tasks=[
  {prompt:'Show system information',allowed:['system_info'],verify:run=>assert.ok(run.history.some(h=>h.result.platform))},
  {prompt:'Use terminal to run this PowerShell command: Write-Output "STONIC_LOCAL_OK"',allowed:['terminal'],verify:run=>assert.match(run.result,/STONIC_LOCAL_OK/)},
  {prompt:'Use plugin with name "fixture-plugin" and input "PLUGIN_LOCAL_OK".',allowed:['plugin'],verify:run=>assert.match(run.result,/PLUGIN_LOCAL_OK/)},
  {prompt:'Create hello.txt containing "Hello from the offline tools".',allowed:['write_file'],verify:async()=>assert.equal(await fs.readFile(path.join(folder,'hello.txt'),'utf8'),'Hello from the offline tools')},
  {prompt:'Read "hello.txt"',allowed:['read_file'],verify:run=>assert.match(run.result,/Hello from the offline tools/)},
  {prompt:'Read "hello.txt" and summarize it in one sentence.',allowed:['read_file'],verify:run=>{assert.match(run.result,/Verified read file result/);assert.match(run.result,/Hello.*offline tools/i);}},
  {prompt:'Create chain.txt containing "Cedar42", then read "chain.txt".',allowed:['write_file','read_file'],verify:async run=>{assert.equal(await fs.readFile(path.join(folder,'chain.txt'),'utf8'),'Cedar42');assert.ok(run.history.some(h=>h.name==='read_file'&&h.args.path==='chain.txt'));assert.match(run.result,/Cedar42/);}},
  {prompt:'Search files for hello',allowed:['search_files','list_files','read_file'],verify:run=>assert.ok(run.history.some(h=>h.name==='search_files'))},
  {prompt:'Save a note titled "Offline fixture" with body "Local tools work".',allowed:['save_note'],verify:async()=>assert.ok((await api('state')).notes.some(n=>n.title.includes('Offline fixture')&&n.body.includes('Local tools work')))},
  {prompt:'Remember that my fixture project code is Cedar42.',allowed:['save_memory'],verify:async()=>assert.match((await api('features/memory/recall',{query:'Cedar42'})).text,/Cedar42/)},
  {prompt:'List my skills',allowed:['skill'],verify:run=>assert.ok(run.history.some(h=>h.name==='skill'&&h.args.action==='list'))},
  {prompt:'Create a simple Visual Hub visual with one blue square.',allowed:['visual'],verify:async()=>{
    const result=await api('features/visuals'),item=result.items?.[0];assert.ok(item?.html);assert.match(item.html,/<\/(?:html|body|svg)>/i);
    const {chromium}=require('playwright-core'),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
    try{const page=await browser.newPage({viewport:{width:1000,height:700}});await page.route('**/*',route=>route.abort());await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'none\'">'+item.html);
      const square=await page.evaluate(()=>[...document.querySelectorAll('body *,svg rect')].some(element=>{const box=element.getBoundingClientRect(),style=getComputedStyle(element);return[style.backgroundColor,style.fill].some(color=>{const values=color?.match(/[\d.]+/g)?.map(Number)||[];return values.length>=3&&values[2]>120&&values[2]>values[0]*1.5&&values[2]>values[1]*1.2;})&&box.width>8&&box.height>8&&Math.abs(box.width-box.height)<2;}));assert.equal(square,true,'The generated visual must render a visible blue square');await page.screenshot({path:path.join(root,'data/benchmarks/offline-tools-visual.png')});
    }finally{await browser.close();}
  }}
 ];
 try{
  await fs.writeFile(path.join(folder,'fixture-plugin.cjs'),'process.stdout.write(JSON.stringify({echo:process.argv[2]}));');
  await api('features/settings',{workspacePath:folder,plugins:[{name:'fixture-plugin',path:'fixture-plugin.cjs',runtime:'node',enabled:true}]},'PATCH');await api('features/local-brain/configure',{brainMode:'offline',threads:3,maxTokens:160});
  const installed=(await api('features/status')).integrations.scrapling.installed;
  if(installed){await api('features/integrations/scrapling/check',{});await api('features/integrations/scrapling/configure',{enabled:true});report.scraplingTools=(await api('features/status')).integrations.scrapling.tools;tasks.push({prompt:'Use scrapling_make_request to fetch text from '+fixtureUrl,allowed:['scrapling_make_request'],verify:run=>assert.match(JSON.stringify(run.history.at(-1).result),/Cedar42/)});}
  for(const item of tasks){
   const begin=Date.now(),response=await api('chat',{message:item.prompt}),id=response.message.taskRunIds?.[0];assert.ok(id,'Expected a real task for '+item.prompt);const reviewed=new Set();let run;
   for(let n=0;n<1600;n++){
    const state=await api('features/status');run=state.runs.find(r=>r.id===id);if(['done','error','stopped'].includes(run?.status))break;
    if(run?.status==='awaiting_approval'&&!reviewed.has(run.approval.id)){
     assert.ok(item.allowed.includes(run.approval.name),'Unexpected tool '+run.approval.name+' for '+item.prompt);
     if(run.approval.name==='write_file')assert.equal(run.approval.args.path,item.prompt.includes('chain.txt')?'chain.txt':'hello.txt');
     if(run.approval.name==='terminal')assert.match(run.approval.args.command,/^\s*Write-Output\s+["']STONIC_LOCAL_OK["']\s*;?\s*$/i);
     if(run.approval.name==='plugin'){assert.equal(run.approval.args.name,'fixture-plugin');assert.equal(run.approval.args.input,'PLUGIN_LOCAL_OK');}
     if(run.approval.name==='skill')assert.equal(run.approval.args.action,'list');
     if(run.approval.name==='visual')assert.equal(run.approval.args.action,'create');
     if(run.approval.name==='scrapling_make_request'){assert.equal(run.approval.args.url,fixtureUrl);assert.ok(!run.approval.args.method||run.approval.args.method==='GET');const empty=value=>value==null||value===''||typeof value==='object'&&Object.keys(value).length===0;assert.ok(['proxy','proxy_auth','auth','cookies'].every(key=>empty(run.approval.args[key])));assert.ok(!Object.keys(run.approval.args.headers||{}).some(key=>/authorization|cookie/i.test(key)));}
     reviewed.add(run.approval.id);await api('features/agents/review',{id,approvalId:run.approval.id,allow:true});
    }
    await new Promise(r=>setTimeout(r,150));
   }
   assert.equal(run?.status,'done',run?.error||'Task did not finish');assert.equal(run.model,'stonic-local');assert.ok(run.history.length);await item.verify(run);
   const entry={prompt:item.prompt,tools:run.history.map(h=>h.name),reviews:reviewed.size,ms:Date.now()-begin};report.cases.push(entry);console.log(JSON.stringify(entry));await fs.writeFile(path.join(root,'data/benchmarks/offline-tools-smoke-20261106.json'),JSON.stringify(report,null,2));
  }
  assert.equal(externalRequests,0);report.passed=true;report.externalRequests=externalRequests;await fs.writeFile(path.join(root,'data/benchmarks/offline-tools-smoke-20261106.json'),JSON.stringify(report,null,2));console.log('Actual local task/tool checks passed; no external provider requests.');
 }finally{await app.workspace.close();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));await new Promise(r=>fixtureServer.close(r));await app.workspace.flush();}
})().catch(error=>{console.error(error);process.exitCode=1;});
