const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {chromium}=require('playwright-core');
(async()=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-embedded-map-'));
 const app=require('../preview.cjs').createPreviewServer({dataDir,fetchImpl:async()=>new Response('<rss><channel/></rss>'),voiceFactory:()=>({status:()=>({configured:false,profile:{}}),hangup:async()=>({ok:true}),stop(){}})});
 const map=http.createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end('<title>Fixture God’s Eye</title><h1>Data layers</h1><button>Flights</button><button>Satellites</button>');});
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));await new Promise(resolve=>map.listen(0,'127.0.0.1',resolve));
 const mapUrl='http://127.0.0.1:'+map.address().port+'/',origin='http://127.0.0.1:'+app.server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.STONIC_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const context=await browser.newContext({viewport:{width:1530,height:900}});await context.route('https://**/*',route=>route.abort());
  await context.route('**/__world-view-url',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({url:mapUrl})}));
  const page=await context.newPage();await page.goto(origin);await page.waitForFunction(()=>window.stonicOriginal?.openWorldView&&window.stonicOriginal.workspaceFrame()?.contentWindow?.__originalBridge);
  await page.evaluate(url=>{window.mapNativeCalls=[];window.stonicDesktop={call:async action=>{mapNativeCalls.push(action);return{url};}};},mapUrl);
  await page.evaluate(()=>stonicOriginal.openWorldView());await page.locator('#stonic-world-view').waitFor({state:'visible'});
  const src=await page.locator('#stonic-world-view iframe').getAttribute('src');assert.equal(new URL(src).searchParams.get('embed'),'full');
  await page.frameLocator('#stonic-world-view iframe').getByRole('button',{name:'Flights',exact:true}).waitFor();
  await page.evaluate(url=>stonicOriginal.openWorldView(url),mapUrl);assert.equal(await page.locator('#stonic-world-view').count(),1);assert.equal(context.pages().length,1);
  await page.evaluate(url=>stonicOriginal.reloadWorldView(url+'restarted/'),mapUrl);assert.equal(new URL(await page.locator('#stonic-world-view iframe').getAttribute('src')).pathname,'/restarted/');
  await page.getByRole('button',{name:'Close God’s Eye View',exact:true}).click();assert.equal(await page.locator('#stonic-world-view iframe').getAttribute('src'),'about:blank');
  const frame=page.frames().find(frame=>frame.url().includes('screen=workspace'));
  await frame.evaluate(async()=>{const frame=__originalBridge.satelliteView();frame.id='fixture-expand-map';document.body.append(frame);await frame.setGodsEyeMode(true);});
  assert.equal(new URL(await frame.locator('#fixture-expand-map').getAttribute('src')).searchParams.get('embed'),'full');
  assert.ok(!(await page.evaluate(()=>mapNativeCalls)).includes('world-view/open'));assert.equal(context.pages().length,1);
  console.log('God’s Eye opens and expands inside Stonic; full controls load without a second window.');
 }finally{
  await browser?.close();await app.workspace.close();app.server.closeAllConnections();map.closeAllConnections();await Promise.all([new Promise(resolve=>app.server.close(resolve)),new Promise(resolve=>map.close(resolve))]);await app.workspace.flush();
  assert.ok(path.relative(os.tmpdir(),dataDir).startsWith('stonic-embedded-map-'));await fs.rm(dataDir,{recursive:true,force:true,maxRetries:3});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
