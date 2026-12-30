function startupTrace(phase){if(process.env.STONIC_STARTUP_DEBUG==='1')process.stderr.write('[Stonic startup] '+phase+'\n');}
startupTrace('entry');
const {app,BrowserWindow,ipcMain,Tray,Menu,globalShortcut,Notification,powerMonitor,dialog,shell,desktopCapturer,session,nativeImage}=require('electron');
startupTrace('electron loaded');
const {spawn}=require('node:child_process');
const net=require('node:net');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {checkUpdate,downloadUpdate}=require('./updates.cjs');
const {createOriginalPresence}=require('./original-presence.cjs');
const {createOriginalAwareness}=require('./original-awareness.cjs');
startupTrace('services loaded');
const root=path.resolve(__dirname,'..');app.setName('Stonic 2');app.setPath('userData',path.join(root,'data','desktop'));
let main,tray,backend,worldViewProcess,worldViewWindow,worldViewUrl='',worldViewStart=null,worldViewError='',origin,token,presence,awareness,quitting=false,presenceTimer,updateTimer,shutdownStarted=false,nativeLocked=true,presenceChecking=false,computerPhase='idle';const secret=crypto.randomBytes(32).toString('hex');
const nativeFile=path.join(root,'data','desktop','settings.json');let settings={awareness:false,launchAtLogin:false,shortcut:'CommandOrControl+Alt+Space',floating:false};try{Object.assign(settings,JSON.parse(fs.readFileSync(nativeFile,'utf8')));}catch{}
startupTrace('settings loaded');
function persist(){fs.mkdirSync(path.dirname(nativeFile),{recursive:true});fs.writeFileSync(nativeFile,JSON.stringify(settings,null,2));}
function trusted(event){const address=event.senderFrame?.url||'';try{if(origin&&new URL(address).origin===origin&&[main?.webContents,presence?.overlay?.webContents,presence?.wallpaper?.webContents].includes(event.sender))return;}catch{}throw new Error('Untrusted window.');}
async function call(route,body){const r=await fetch(origin+'/api/'+route,{method:body?'POST':'GET',headers:{'x-workspace-token':token,'x-native-secret':secret,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const value=await r.json();if(!r.ok){const error=new Error(value.error||value.message||'Stonic could not complete this desktop request.');error.status=r.status;error.code=value.code;throw error;}return value;}
function show(){if(main?.isMinimized())main.restore();main?.show();main?.focus();}
function stop(){main?.webContents.send('native:event',{type:'stop'});void call('computer/stop',{}).catch(()=>{});void call('features/status').then(s=>Promise.allSettled((s.runs||[]).filter(r=>['running','queued','awaiting_approval'].includes(r.status)).map(r=>call('features/agents/stop',{id:r.id})))).catch(()=>{});}
function floating(){if(!presence)return;if(presence.getState().overlay){presence.setPrefs({enabled:false});show();}else presence.goDesktop();}
function protect(win){win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:\/\//.test(url))void shell.openExternal(url);return{action:'deny'};});win.webContents.on('will-navigate',(event,url)=>{if(new URL(url).origin!==origin){event.preventDefault();if(/^https?:\/\//.test(url))void shell.openExternal(url);}});}
function shortcuts(){globalShortcut.unregisterAll();globalShortcut.register(settings.shortcut,()=>main?.webContents.send('native:event',{type:'toggle-voice'}));globalShortcut.register('CommandOrControl+Alt+S',show);globalShortcut.register('CommandOrControl+Alt+F',floating);globalShortcut.register('CommandOrControl+Alt+Escape',stop);}
function startContext(){awareness?.configure({enabled:settings.awareness===true});}
async function availableLocalPort(){const server=net.createServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
async function startWorldView(parentOrigin){
  const folder=path.join(root,'features','gods-eye-view'),node=path.join(root,'extensions','node.exe'),vite=path.join(folder,'node_modules','vite','bin','vite.js');
  if(!fs.existsSync(vite)||!fs.existsSync(node))return'';
  const port=await availableLocalPort();
  const providerState=await call('features/world-view/providers/environment');if(providerState.error)throw new Error(providerState.error);const providerEnv=providerState.env&&typeof providerState.env==='object'?providerState.env:{};
  const env={PATH:process.env.PATH||'',SYSTEMROOT:process.env.SYSTEMROOT||'',WINDIR:process.env.WINDIR||'',TEMP:process.env.TEMP||'',TMP:process.env.TMP||'',APPDATA:process.env.APPDATA||'',LOCALAPPDATA:process.env.LOCALAPPDATA||'',USERPROFILE:process.env.USERPROFILE||'',...providerEnv,HOST:'127.0.0.1',PORT:String(port),GEV_ALLOWED_HOSTS:'127.0.0.1',GEV_EMBED_FRAME_ANCESTORS:parentOrigin};
  worldViewUrl=`http://127.0.0.1:${port}/`;
  const pointer=path.join(root,'data','desktop','world-view.json');
  let output='',childError=null;
  try{worldViewProcess=spawn(node,[vite,'--host','127.0.0.1','--port',String(port),'--strictPort'],{cwd:folder,windowsHide:true,env,stdio:['ignore','pipe','pipe']});}
  catch(error){worldViewUrl='';throw error;}
  const child=worldViewProcess,attemptUrl=worldViewUrl;const invalidate=reason=>{if(worldViewProcess!==child)return;worldViewProcess=null;worldViewUrl='';worldViewError=reason;try{fs.rmSync(pointer,{force:true});}catch{}main?.webContents.send('native:event',{type:'world-view-error',message:reason});};
  const collect=chunk=>{output=(output+chunk.toString()).slice(-12000);};
  worldViewProcess.stdout.on('data',collect);worldViewProcess.stderr.on('data',collect);
  worldViewProcess.once('error',error=>{childError=error;invalidate('World View could not start. Restart it from Settings → God’s Eye View.');});
  worldViewProcess.once('exit',(code)=>{childError=new Error(`World View stopped (${code}).`);invalidate('World View stopped. Restart it from Settings → God’s Eye View.');});
  for(let attempt=0;attempt<120;attempt++){
    if(childError){if(child.exitCode===null&&!child.killed)child.kill();invalidate(childError.message);throw new Error(`${childError.message} ${output.slice(-1500)}`);}
    try{const response=await fetch(attemptUrl+'?embed=1',{signal:AbortSignal.timeout(800)});if(response.ok){await response.body?.cancel();fs.mkdirSync(path.dirname(pointer),{recursive:true});if(worldViewProcess!==child)throw new Error('World View startup was stopped.');fs.writeFileSync(pointer,JSON.stringify({url:attemptUrl,updatedAt:Date.now()}));return attemptUrl;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  if(child.exitCode===null&&!child.killed)child.kill();invalidate('World View did not become ready. Restart it from Settings → God’s Eye View.');throw new Error(`World View did not become ready. ${output.slice(-1500)}`);
}
async function openWorldView(){
  if(worldViewStart)await worldViewStart;
  if(!worldViewUrl)throw new Error('God’s Eye View is not ready. Restart it from Settings → God’s Eye View.');
  // The console belongs to the Stonic workspace, including native/voice opens.
  if(worldViewWindow&&!worldViewWindow.isDestroyed())worldViewWindow.close();
  worldViewWindow=null;show();
  main?.webContents.send('native:event',{type:'world-view/open',url:worldViewUrl});
  return{ok:true,url:worldViewUrl,embedded:true};
}
async function restartWorldView(){
  if(worldViewStart)await worldViewStart.catch(()=>{});
  if(worldViewWindow&&!worldViewWindow.isDestroyed())worldViewWindow.destroy();worldViewWindow=null;
  const previous=worldViewProcess;worldViewProcess=null;worldViewUrl='';if(previous&&previous.exitCode===null)previous.kill();
  worldViewError='';worldViewStart=startWorldView(origin).catch(error=>{worldViewUrl='';worldViewError=String(error.message||error).slice(0,2000);throw error;});
  const url=await worldViewStart;if(!url)throw new Error('God’s Eye View could not start. Check the bundled feature dependencies and restart Stonic 2.');return{ok:true,url};
}
async function syncPresenceSafety(){
  if(presenceChecking||quitting||!presence)return;presenceChecking=true;
  try{const lock=await call('features/lock/status');if(typeof lock.locked!=='boolean')throw Error('Lock status unavailable.');nativeLocked=lock.locked;presence.setLocked(nativeLocked);if(!nativeLocked&&presence.prefs.enabled){const computer=await call('computer/status');computerPhase=computer.running?'running':computer.phase||'idle';}}
  catch{nativeLocked=true;presence.setLocked(true);computerPhase='idle';}
  finally{presenceChecking=false;}
}
async function boot(){
  startupTrace('boot entered');
  const node=path.join(root,'extensions','node.exe');if(!fs.existsSync(node))throw new Error('Run tools\\Setup local features.ps1 to install the Node 24 runtime required by memory search.');backend=spawn(node,[path.join(root,'preview.cjs'),String(settings.backendPort||0)],{cwd:root,windowsHide:true,env:{...process.env,STONIC_NATIVE_SECRET:secret},stdio:['ignore','pipe','pipe']});
  let log='';origin=await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(new Error('The workspace did not start in time. '+log.slice(-600))),25000);backend.stdout.on('data',b=>{const m=b.toString().match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timeout);resolve(m[0]);}});backend.stderr.on('data',b=>log=(log+b.toString()).slice(-3000));backend.once('error',reject);backend.once('exit',code=>{if(!quitting)reject(new Error('The workspace stopped ('+code+'). '+log.slice(-600)));});});
  startupTrace('backend listening');
  fs.mkdirSync(path.join(root,'data','desktop'),{recursive:true});fs.writeFileSync(path.join(root,'data','desktop','session.json'),JSON.stringify({url:origin,pid:process.pid,startedAt:new Date().toISOString()}));
  settings.backendPort=Number(new URL(origin).port);persist();
  const page=await(await fetch(origin)).text();token=page.match(/name="workspace-token" content="([a-f0-9]+)"/)?.[1];if(!token)throw new Error('The workspace did not provide its session token.');
  try{fs.rmSync(path.join(root,'data','desktop','world-view.json'),{force:true});}catch{}
  worldViewError='';worldViewStart=startWorldView(origin).catch(error=>{worldViewUrl='';worldViewError=String(error.message||error).slice(0,2000);try{fs.appendFileSync(path.join(root,'data','desktop','startup.stderr.log'),'[God’s Eye] '+worldViewError+'\n');}catch{}return'';});
  session.defaultSession.setPermissionRequestHandler((contents,permission,callback,details)=>{let requested='';try{requested=new URL(details.requestingUrl||contents.getURL()).origin;}catch{}const allowedOrigins=[origin,...(worldViewUrl?[new URL(worldViewUrl).origin]:[])];callback(allowedOrigins.includes(requested)&&['media','display-capture','notifications'].includes(permission));});
  session.defaultSession.setDisplayMediaRequestHandler(async(request,callback)=>{try{if(new URL(request.frame.url).origin!==origin)return callback({});const sources=await desktopCapturer.getSources({types:['screen','window']});const shown=sources.slice(0,8);const result=await dialog.showMessageBox(main,{type:'question',title:'Share a screen or window',message:'Choose what Stonic can preview.',buttons:[...shown.map(s=>s.name),'Cancel'],cancelId:shown.length});callback(result.response<shown.length?{video:shown[result.response]}:{});}catch{callback({});}});
  presence=createOriginalPresence({root,userDataDir:app.getPath('userData'),origin:()=>origin,isLocked:()=>nativeLocked,initialPrefs:{enabled:settings.floating,size:settings.floatingSize},onPrefs:prefs=>{settings.floating=prefs.enabled;settings.floatingSize=prefs.size;persist();}});presence.registerIpc();presence.watchScreenAgent({getState:()=>({phase:computerPhase})});
  awareness=createOriginalAwareness({root,userDataDir:app.getPath('userData'),sendContext:input=>call('features/native/context',input),emit:event=>main?.webContents.send('native:event',{type:'awareness',event})});
  await syncPresenceSafety();
  main=new BrowserWindow({title:'Stonic 2',width:1530,height:880,minWidth:1000,minHeight:650,backgroundColor:'#05090c',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false}});presence.attachMainWindow(main);protect(main);show();await main.loadURL(origin+(process.argv.includes('--setup')?'#setup':''));main.on('close',()=>{if(!quitting){quitting=true;app.quit();}});main.webContents.on('render-process-gone',()=>{presence.hostReady=false;presence.handleLock();show();});
  const image=nativeImage.createFromPath(path.join(root,'reference','original','dist','logo_withoutbackground.png'));tray=new Tray(image.resize({width:24,height:24}));tray.setToolTip('Stonic 2');tray.setContextMenu(Menu.buildFromTemplate([{label:'Open Stonic 2',click:show},{label:'Floating companion',click:floating},{label:'Stop voice and desktop control',click:stop},{label:'Lock Stonic',click:()=>void call('features/lock/now',{}).catch(()=>{})},{type:'separator'},{label:'Quit',click:()=>{quitting=true;app.quit();}}]));tray.on('double-click',show);
  shortcuts();startContext();presenceTimer=setInterval(()=>void syncPresenceSafety(),2500);presenceTimer.unref();
  const checkScheduledUpdate=async()=>{try{const features=await call('features/status');if(!features.settings?.automaticUpdates)return;const update=await checkUpdate(features.settings,app.getVersion());if(update.available)new Notification({title:'Stonic 2 update available',body:'Version '+update.version+' passed signature verification. Open Desktop settings to review the download.'}).show();}catch{}};
  updateTimer=setInterval(checkScheduledUpdate,24*60*60*1000);updateTimer.unref();void checkScheduledUpdate();
  for(const name of ['lock-screen','suspend'])powerMonitor.on(name,()=>{stop();void call('features/native/context',{event:name==='lock-screen'?'lock':'suspend'}).catch(()=>{});});
}
ipcMain.handle('stonic:native',async(event,action,input={})=>{trusted(event);
  if(action==='companion/stop'){stop();return{ok:true};}if(action==='companion/hide'){presence?.setPrefs({enabled:false});return{ok:true};}if(action==='voice/toggle'){main?.webContents.send('native:event',{type:'toggle-voice'});return{ok:true};}if(action==='voice/interrupt'){main?.webContents.send('native:event',{type:'interrupt'});return{ok:true};}
  if(action==='status')return{...settings,floating:presence?.prefs.enabled===true,floatingSize:presence?.prefs.size||'m',presence:presence?.getState(),awarenessStatus:awareness?.status(),version:app.getVersion(),native:true};
  if(action==='world-view/url'){if(worldViewStart)await worldViewStart;return{url:worldViewUrl};}
  if(action==='world-view/open')return openWorldView();
  if(action==='world-view/restart'){const result=await restartWorldView();main?.webContents.send('native:event',{type:'world-view/restarted',url:result.url});return result;}
  if(action==='world-view/close'){main?.webContents.send('native:event',{type:'world-view/close'});if(worldViewWindow&&!worldViewWindow.isDestroyed())worldViewWindow.close();return{ok:true};}
  if(action==='presence/preferences')return presence?.setPrefs({enabled:typeof input.enabled==='boolean'?input.enabled:undefined,size:['s','m','l'].includes(input.size)?input.size:undefined,wallpaper:typeof input.wallpaper==='boolean'?input.wallpaper:undefined})||{ok:false};
  if(action==='awareness/status')return awareness.status();
  if(action==='awareness/snapshot')return awareness.snapshot();
  if(action==='awareness/screenshot')return nativeLocked?{ok:false,error:'locked'}:await(awareness?.captureScreen?.()||Promise.resolve({ok:false,error:'awareness_off'}));
  if(action==='show'){show();return{ok:true};}if(action==='floating'){floating();return{ok:true};}
  if(action==='minimize'){main?.minimize();return{ok:true};}
  if(action==='open-external'){
    let target;try{target=new URL(String(input.url||''));}catch{throw new Error('Choose a valid external link.');}
    const allowed=['aistudio.google.com','elevenlabs.io','stonicai.com','www.youtube.com','youtube.com','mail.google.com','whatsapp.com','openrouter.ai'];
    if(target.protocol!=='https:'||!allowed.includes(target.hostname)||target.username||target.password)throw new Error('This external link is not allowed.');
    await shell.openExternal(target.href);return{ok:true};
  }
  if(action==='companion/resize'){if(!['s','m','l'].includes(input.size))throw new Error('Choose a companion size.');presence?.setPrefs({size:input.size});return{ok:true};}
  if(action==='notes/open-folder'){const selected=await call('notes/folders/open',{path:input.path});const error=await shell.openPath(selected.path);if(error)throw new Error(error);return{ok:true};}
  if(action==='skills/open-folder'){const folder=path.join(root,'data','workspace','skills','custom');fs.mkdirSync(folder,{recursive:true});const error=await shell.openPath(folder);if(error)throw new Error(error);return{ok:true};}
  if(action==='context/capture-screen'){const lock=await call('features/lock/status');if(lock.locked!==false)throw new Error('Unlock Stonic before sharing an image.');const sources=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:1280,height:720},fetchWindowIcons:false});const choices=sources.filter(source=>!source.thumbnail.isEmpty()).slice(0,12);if(!choices.length)throw new Error('No screen or window image is available.');const selected=await dialog.showMessageBox(main,{type:'question',title:'Share one image with Stonic',message:'Choose the screen or window to preview. Nothing is sent until you approve the preview.',buttons:[...choices.map(source=>source.name),'Cancel'],cancelId:choices.length,defaultId:choices.length});if(selected.response>=choices.length)return{cancelled:true};if((await call('features/lock/status')).locked!==false)throw new Error('Stonic is locked.');return{cancelled:false,data:'data:image/png;base64,'+choices[selected.response].thumbnail.toPNG().toString('base64')};}
  if(action==='choose-folder'){const result=await dialog.showOpenDialog(main,{properties:['openDirectory']});return{path:result.canceled?'':result.filePaths[0]};}
  if(action==='pick-and-read-files'){
    const multimodal={name:'Files Stonic can read',extensions:['jpg','jpeg','png','webp','pdf','doc','docx','txt','md','csv','json','xlsx','mp3','wav','mpeg']};
    const result=await dialog.showOpenDialog(main,{properties:['openFile','multiSelections'],filters:input.anyType===true?[{name:'All files',extensions:['*']}]:[multimodal]});
    if(result.canceled)return[];
    const mimeByExtension={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',txt:'text/plain',md:'text/markdown',csv:'text/csv',json:'application/json',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',mp3:'audio/mpeg',wav:'audio/wav',mpeg:'audio/mpeg'};
    const files=[];let total=0;
    for(const filePath of result.filePaths.slice(0,5)){
      const stat=fs.statSync(filePath);if(!stat.isFile())continue;
      if(stat.size>10*1024*1024)throw new Error('Choose files smaller than 10 MB.');
      total+=stat.size;if(total>20*1024*1024)throw new Error('Choose up to 20 MB of files at a time.');
      const extension=path.extname(filePath).slice(1).toLowerCase(),data=fs.readFileSync(filePath);
      files.push({name:path.basename(filePath),data:data.toString('base64'),mimeType:mimeByExtension[extension]||'application/octet-stream',path:filePath});
    }
    return files;
  }
  if(action==='settings'){if(typeof input.awareness==='boolean')settings.awareness=input.awareness;if(typeof input.launchAtLogin==='boolean'){settings.launchAtLogin=input.launchAtLogin;app.setLoginItemSettings({openAtLogin:input.launchAtLogin,path:process.execPath,args:[root]});}if(input.shortcut){settings.shortcut=String(input.shortcut).slice(0,100);}persist();shortcuts();startContext();return settings;}
  if(action==='notify'){if(Notification.isSupported())new Notification({title:String(input.title||'Stonic 2').slice(0,100),body:String(input.body||'').slice(0,500)}).show();return{ok:true};}
  if(action==='voice-state'){awareness?.setVoiceState(input);if(input.locked===true){nativeLocked=true;presence?.setLocked(true);}return{ok:true};}
  if(action==='visual/export'){
    const format=input.format==='pdf'?'pdf':'png';const choice=await dialog.showSaveDialog(main,{title:'Export visual',defaultPath:String(input.title||'Stonic visual').replace(/[<>:"/\\|?*]/g,'-')+'.'+format,filters:[{name:format.toUpperCase(),extensions:[format]}]});if(choice.canceled)return{cancelled:true};let content;
    if(format==='pdf'){const frames=main.webContents.mainFrame.framesInSubtree;const frame=frames.find(f=>f.url==='about:srcdoc');if(!frame)throw new Error('Open a generated visual before exporting it.');content=await frame.printToPDF({printBackground:true,preferCSSPageSize:true});}
    else{const b=input.bounds||{},area=main.getContentBounds();const rectangle={x:Math.max(0,Math.floor(Number(b.x)||0)),y:Math.max(0,Math.floor(Number(b.y)||0)),width:Math.min(area.width,Math.max(1,Math.floor(Number(b.width)||1))),height:Math.min(area.height,Math.max(1,Math.floor(Number(b.height)||1)))};content=(await main.webContents.capturePage(rectangle)).toPNG();}
    fs.writeFileSync(choice.filePath,content);return{path:choice.filePath,format};
  }
  if(action==='visual/capture-page'){
    if(typeof input.html!=='string'||input.html.length>750000)throw new Error('Choose a visual page smaller than 750 KB.');
    const choice=await dialog.showSaveDialog(main,{title:'Save the full visual page',defaultPath:String(input.title||'Stonic visual').replace(/[<>:"/\\|?*]/g,'-')+'.png',filters:[{name:'PNG',extensions:['png']}]});if(choice.canceled)return{cancelled:true};
    const {captureVisualPage}=require('../reference/original/electron/services/visual-page-capture.js');const shot=await captureVisualPage({html:input.html,width:input.width,height:input.height});fs.writeFileSync(choice.filePath,shot.png);return{path:choice.filePath,width:shot.width,height:shot.height};
  }
  if(action==='update/check'){const features=await call('features/status');return checkUpdate(features.settings,app.getVersion());}
  if(action==='update/download'){const features=await call('features/status');const manifest=await checkUpdate(features.settings,app.getVersion());const result=await dialog.showMessageBox(main,{title:'Download Stonic 2 update',message:'Download the verified update '+manifest.version+' from '+new URL(manifest.url).host+'?',buttons:['Download','Cancel'],cancelId:1});if(result.response!==0)return{cancelled:true};const recovery=await call('features/backups',{label:'Before update '+manifest.version});const downloaded=await downloadUpdate(manifest,path.join(root,'data','updates'));return{...downloaded,recoveryBackup:recovery.backup?.id};}
  throw new Error('Unknown desktop action.');
});
startupTrace('requesting instance lock');
if(!app.requestSingleInstanceLock()){startupTrace('secondary instance');app.quit();}else{startupTrace('primary instance');app.on('second-instance',show);app.whenReady().then(()=>{startupTrace('ready');return boot();}).catch(error=>{startupTrace('boot error: '+error.name+': '+error.message); dialog.showErrorBox('Stonic 2 could not start',error.message);quitting=true;app.quit();});}
app.on('before-quit',event=>{quitting=true;clearInterval(presenceTimer);clearInterval(updateTimer);globalShortcut.unregisterAll();presence?.close();if(worldViewWindow&&!worldViewWindow.isDestroyed())worldViewWindow.destroy();if(!shutdownStarted&&backend&&origin&&token){event.preventDefault();shutdownStarted=true;Promise.race([Promise.resolve(awareness?.close()).then(()=>call('native/shutdown',{})),new Promise(resolve=>setTimeout(resolve,12000))]).catch(()=>{}).finally(()=>{worldViewProcess?.kill();backend?.kill();app.exit(0);});}else{void awareness?.close();worldViewProcess?.kill();backend?.kill();}});
app.on('window-all-closed',()=>{if(!quitting){quitting=true;app.quit();}});
