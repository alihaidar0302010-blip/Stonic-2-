'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),{chromium}=require(root+'/node_modules/playwright-core');
(async()=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-offline-ui-'));let ready=false,completed=false;
 const app=require('../preview.cjs').createPreviewServer({dataDir,fetchImpl:async()=>{throw Error('No cloud access in offline UI test');},localBrainFactory:()=>({status:()=>({installed:true,ready,running:ready,model:'Local fixture',threads:3,modelPath:'D:/fixture.gguf'}),start:async()=>{ready=true;return{ready};},stop:async()=>{ready=false;return{ready};},close:async()=>{},complete:async(messages,options)=>{completed=false;options.onDelta?.('Visible streamed text');await new Promise(resolve=>setTimeout(resolve,1800));options.onDelta?.(' is complete.');completed=true;return{content:'Visible streamed text is complete.',local:true,finishReason:'stop',usage:{prompt_tokens:15,completion_tokens:6,total_tokens:21},performance:{firstTokenMs:1,totalMs:1800}};}})});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));let browser;
 try{
  // A persisted offline selection must survive a cold page load, before any UI mounts.
  const configured=await fetch('http://127.0.0.1:'+app.server.address().port+'/api/features/local-brain/configure',{method:'POST',headers:{'x-workspace-token':app.workspace.token,'Content-Type':'application/json'},body:JSON.stringify({brainMode:'offline',threads:3,maxTokens:160})});assert.equal(configured.status,200);
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const context=await browser.newContext({viewport:{width:1530,height:900}});await context.route('https://**/*',r=>r.abort());const page=await context.newPage();await page.goto('http://127.0.0.1:'+app.server.address().port);await page.waitForFunction(()=>!!window.stonicOriginal?.workspaceFrame()?.contentWindow?.__stonicWorkspace);
  const frame=page.frames().find(f=>f.url().includes('screen=workspace'));await frame.getByRole('button',{name:/^setting$/i}).click();const nav=frame.locator('.stonic-settings-nav');await nav.getByRole('button',{name:'Offline brain',exact:true}).click();const panel=frame.locator('[data-stonic-advanced-panel]');await panel.locator('#local-brain-mode').waitFor();assert.equal(await frame.locator('[data-stonic-advanced-panel]').count(),1);assert.equal(await panel.getByRole('heading',{name:'Connected tools',exact:true}).count(),1);assert.equal(await panel.getByText('clipboard write',{exact:true}).count(),1);assert.equal(await panel.getByText('web research',{exact:true}).count(),1);
  await panel.locator('#local-brain-mode').selectOption('offline');await panel.locator('#local-brain-save').click();await panel.locator('#local-brain-mode').waitFor();assert.equal(await panel.locator('#local-brain-mode').inputValue(),'offline');assert.equal(await panel.locator('#local-brain-threads').inputValue(),'3');
  await page.screenshot({path:path.join(root,'data','benchmarks','offline-brain-settings.png')});
  // Exercise the same send handler used by the original Stonic chat composer.
  await frame.evaluate(()=>{document.querySelector('[aria-label="Close"]')?.click();});
  await frame.evaluate(()=>{void window.__stonicWorkspace.send('Explain offline operation.');});
  await frame.getByText('Visible streamed text',{exact:true}).waitFor({timeout:10000});assert.equal(completed,false,'text must be visible before generation completes');
  await frame.getByText('Visible streamed text is complete.',{exact:true}).waitFor({timeout:10000});assert.equal(await frame.getByText('Visible streamed text is complete.',{exact:true}).count(),1,'replace the streamed placeholder when the saved reply arrives');
  console.log(JSON.stringify({inlineOfflineSettings:true,savedOfflineDefault:true,streamedBeforeCompletion:true,finalReply:true}));
 }finally{await browser?.close();await app.workspace.close();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));await app.workspace.flush();}
})().catch(e=>{console.error(e);process.exitCode=1;});
