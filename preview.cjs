const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { createWorkspace } = require('./backend/workspace.cjs');
const originalUi=require('./backend/original-ui.cjs').createOriginalUi(__dirname);
const townUi=require('./backend/original-town-ui.cjs').createOriginalTownUi(__dirname);

const root = path.resolve(__dirname, 'reference', 'original', 'dist');
const demoRoot = path.resolve(__dirname, 'frontend');
const port = Number(process.argv[2] || 9132);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.glsl': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4',
};
let browserWorldViewProcess=null;

async function availableLocalPort(){
  const listener=net.createServer();
  await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);});
  const port=listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  return port;
}

async function startBrowserWorldView(parentPort){
  const folder=path.join(__dirname,'features','gods-eye-view');
  const node=path.join(__dirname,'extensions','node.exe');
  const vite=path.join(folder,'node_modules','vite','bin','vite.js');
  if(!fs.existsSync(node)||!fs.existsSync(vite))throw new Error('The bundled God’s Eye View runtime is missing.');
  const port=await availableLocalPort();
  const url=`http://127.0.0.1:${port}/`;
  const pointer=path.join(__dirname,'data','desktop',`world-view-${parentPort}.json`);
  const env={PATH:process.env.PATH||'',SYSTEMROOT:process.env.SYSTEMROOT||'',WINDIR:process.env.WINDIR||'',TEMP:process.env.TEMP||'',TMP:process.env.TMP||'',APPDATA:process.env.APPDATA||'',LOCALAPPDATA:process.env.LOCALAPPDATA||'',USERPROFILE:process.env.USERPROFILE||'',HOST:'127.0.0.1',PORT:String(port),GEV_ALLOWED_HOSTS:'127.0.0.1',GEV_EMBED_FRAME_ANCESTORS:`http://127.0.0.1:${parentPort} http://localhost:${parentPort}`};
  let output='',childError=null;
  browserWorldViewProcess=spawn(node,[vite,'--host','127.0.0.1','--port',String(port),'--strictPort'],{cwd:folder,windowsHide:true,env,stdio:['ignore','pipe','pipe']});
  const child=browserWorldViewProcess;
  const collect=chunk=>{output=(output+chunk.toString()).slice(-12000);};
  child.stdout.on('data',collect);child.stderr.on('data',collect);
  const invalidate=()=>{if(browserWorldViewProcess!==child)return;browserWorldViewProcess=null;try{fs.rmSync(pointer,{force:true});}catch{}};
  child.once('error',error=>{childError=error;invalidate();});
  child.once('exit',code=>{childError=new Error(`World View exited (${code}).`);invalidate();});
  for(let attempt=0;attempt<120;attempt++){
    if(childError)break;
    try{const response=await fetch(url+'?embed=1',{signal:AbortSignal.timeout(800)});if(response.ok){await response.body?.cancel();fs.mkdirSync(path.dirname(pointer),{recursive:true});if(browserWorldViewProcess!==child)throw new Error('World View startup was stopped.');fs.writeFileSync(pointer,JSON.stringify({url,updatedAt:Date.now()}));console.log('Stonic World View: '+url);return url;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  child.kill();invalidate();
  throw new Error(`World View did not become ready. ${childError?.message||''} ${output.slice(-1000)}`);
}

function createPreviewServer(options = {}) {
const workspace = createWorkspace({dataDir: options.dataDir || path.join(__dirname,'data','workspace'),fetchImpl:options.fetchImpl,voiceFactory:options.voiceFactory,providerSecretsStore:options.providerSecretsStore});
const server=http.createServer(async (request, response) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
  catch { response.writeHead(400); response.end(); return; }
  if(townUi.handle(request,response,pathname,workspace.token))return;
  if(pathname==='/__original/renderer.js'){
    try{const content=originalUi.renderer();response.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});response.end(request.method==='HEAD'?undefined:content);}catch(error){response.writeHead(500,{'Content-Type':'text/plain'});response.end(error.message);}return;
  }
  if(pathname==='/__original/screen'){
    const content='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="workspace-token" content="'+workspace.token+'"><title>Stonic 3.1.19 original screen</title><link rel="stylesheet" href="/assets/'+originalUi.css+'"><style>html,body,#root{margin:0;width:100%;height:100%;background:transparent}body{overflow:hidden}</style><script src="/__demo/original-bridge.js"></script><script type="module" src="/__original/renderer.js"></script></head><body><div id="root"></div></body></html>';
    response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self' http://127.0.0.1:*; form-action 'none'; object-src 'none'; base-uri 'none'"});response.end(request.method==='HEAD'?undefined:content);return;
  }
  if(pathname==='/__world-view-url'){
    if(request.method!=='GET'||request.headers['x-workspace-token']!==workspace.token){response.writeHead(403,{'Cache-Control':'no-store'});response.end();return;}
    const parentPort=server.address()?.port;
    const pointer=process.env.STONIC_NATIVE_SECRET?path.join(__dirname,'data','desktop','world-view.json'):path.join(__dirname,'data','desktop',`world-view-${parentPort}.json`);
    try{const saved=JSON.parse(fs.readFileSync(pointer,'utf8')),url=new URL(saved.url);if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!Number(url.port))throw new Error('Invalid local map URL.');response.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});response.end(JSON.stringify({url:url.href}));}
    catch{response.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});response.end(JSON.stringify({error:'World View is not ready.'}));}
    return;
  }
  if(pathname==='/api/world-view/providers'||pathname==='/api/world-view/providers/check'){
    const json=(status,payload)=>{response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});response.end(JSON.stringify(payload));};
    if(request.headers['x-workspace-token']!==workspace.token){json(403,{error:'This local settings request is not authorized.'});return;}
    const isCheck=pathname.endsWith('/check');
    if((isCheck&&request.method!=='POST')||(!isCheck&&!['GET','POST'].includes(request.method))){json(405,{error:'Method not allowed.'});return;}
    const parentPort=server.address()?.port;
    const pointer=process.env.STONIC_NATIVE_SECRET?path.join(__dirname,'data','desktop','world-view.json'):path.join(__dirname,'data','desktop',`world-view-${parentPort}.json`);
    let base;
    try{const saved=JSON.parse(fs.readFileSync(pointer,'utf8'));base=new URL(saved.url);if(base.protocol!=='http:'||base.hostname!=='127.0.0.1'||!Number(base.port)||base.pathname!=='/')throw new Error('Invalid local map address.');}
    catch{json(503,{error:'God’s Eye View is starting. Try again in a moment.'});return;}
    let body;
    if(request.method==='POST'){
      const chunks=[];let size=0;
      try{for await(const chunk of request){size+=chunk.length;if(size>8192){json(413,{error:'Provider settings request is too large.'});return;}chunks.push(chunk);}}
      catch{json(400,{error:'Provider settings request could not be read.'});return;}
      body=Buffer.concat(chunks).toString('utf8');
      try{const parsed=JSON.parse(body||'{}');if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error();}
      catch{json(400,{error:'Provider settings must be a JSON object.'});return;}
    }
    try{
      const setupPath=isCheck?'/api/setup/check':request.method==='GET'?'/api/setup/status':'/api/setup/keys';
      const target=new URL(setupPath,base);
      const upstream=await fetch(target,{method:request.method,headers:{Origin:base.origin,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body}:{}),signal:AbortSignal.timeout(20000)});
      const text=await upstream.text();
      response.writeHead(upstream.status,{'Content-Type':upstream.headers.get('content-type')||'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      response.end(text);
    }catch{json(503,{error:'God’s Eye View provider settings are temporarily unavailable.'});}
    return;
  }
  if(pathname.startsWith('/api/')) { await workspace.handle(request,response,new URL(request.url,'http://localhost')); return; }
  if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405); response.end(); return; }
  if (pathname === '/__preview/appearance.js') {
    const content = fs.readFileSync(path.join(__dirname, 'preview-appearance.js'));
    response.writeHead(200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Content-Length': content.length,
      'Cache-Control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : content);
    return;
  }
  if (pathname === '/' || pathname === '/index.html') {
    const content = Buffer.from(fs.readFileSync(path.join(demoRoot, 'index.html'),'utf8').replace('</head>','<meta name="workspace-token" content="'+workspace.token+'"></head>'));
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': content.length,
      'Cache-Control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : content);
    return;
  }
  let selectedRoot = root;
  if (pathname.startsWith('/__demo/')) { selectedRoot=demoRoot; pathname=pathname.slice('/__demo'.length); }
  if (pathname === '/recovered-ui') { response.writeHead(302, {'Location':'/recovered-ui/'}); response.end(); return; }
  if (pathname.startsWith('/recovered-ui/')) { pathname=pathname.slice('/recovered-ui'.length); if(pathname==='/') pathname='/index.html'; }
  const file = path.resolve(selectedRoot, '.' + pathname);
  const relative = path.relative(selectedRoot, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    response.writeHead(403); response.end(); return;
  }
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) {
      response.writeHead(404); response.end('Not found'); return;
    }
    response.writeHead(200, {
      'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (request.method === 'HEAD') { response.end(); return; }
    fs.createReadStream(file).on('error', () => response.destroy()).pipe(response);
  });
});
server.on('close',()=>workspace.close());
return {server,workspace};
}
if(require.main===module){(async()=>{
  await require('./backend/workspace-backups.cjs').applyPendingRestore({dataDir:path.join(__dirname,'data','workspace')});
  const {server,workspace}=createPreviewServer();
  let shuttingDown=false;
  const browserPointer=()=>path.join(__dirname,'data','desktop',`world-view-${server.address()?.port}.json`);
  const stop=()=>{if(shuttingDown)return;shuttingDown=true;browserWorldViewProcess?.kill();try{if(!process.env.STONIC_NATIVE_SECRET)fs.rmSync(browserPointer(),{force:true});}catch{}server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),2500).unref();};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);process.once('exit',()=>browserWorldViewProcess?.kill());
  server.on('close',()=>{browserWorldViewProcess?.kill();if(!process.env.STONIC_NATIVE_SECRET)try{fs.rmSync(browserPointer(),{force:true});}catch{}});
  server.on('error',async error=>{
    if(error.code==='EADDRINUSE'&&process.env.STONIC_NATIVE_SECRET){server.listen(0,'127.0.0.1',()=>console.log('Stonic independent workspace: http://127.0.0.1:'+server.address().port));return;}
    workspace.close();
    if(error.code==='EADDRINUSE'){
      try{const response=await fetch('http://127.0.0.1:'+port+'/',{signal:AbortSignal.timeout(2000)});const content=await response.text();if(content.includes('name="workspace-token"')&&content.includes('<title>Stonic 2</title>')){console.log('The workspace is already running: http://127.0.0.1:'+port);return;}}catch{}
      console.error('Port '+port+' is being used by another application. Choose another port: node preview.cjs 9131');
    }else console.error('Workspace could not start: '+error.message);
    process.exitCode=1;
  });
  server.listen(port,'127.0.0.1',()=>{const activePort=server.address().port;console.log(`Stonic independent workspace: http://127.0.0.1:${activePort}`);if(!process.env.STONIC_NATIVE_SECRET)void startBrowserWorldView(activePort).catch(error=>console.error('Stonic World View could not start: '+error.message));});
})().catch(error=>{console.error('Workspace recovery/startup failed: '+error.message);process.exitCode=1;});}
module.exports={createPreviewServer};

