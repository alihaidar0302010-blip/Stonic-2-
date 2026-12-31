const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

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
  const stop=()=>{if(shuttingDown)return;shuttingDown=true;server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),2500).unref();};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  server.on('error',async error=>{
    if(error.code==='EADDRINUSE'&&process.env.STONIC_NATIVE_SECRET){server.listen(0,'127.0.0.1',()=>console.log('Stonic independent workspace: http://127.0.0.1:'+server.address().port));return;}
    workspace.close();
    if(error.code==='EADDRINUSE'){
      try{const response=await fetch('http://127.0.0.1:'+port+'/',{signal:AbortSignal.timeout(2000)});const content=await response.text();if(content.includes('name="workspace-token"')&&content.includes('<title>Stonic 2</title>')){console.log('The workspace is already running: http://127.0.0.1:'+port);return;}}catch{}
      console.error('Port '+port+' is being used by another application. Choose another port: node preview.cjs 9131');
    }else console.error('Workspace could not start: '+error.message);
    process.exitCode=1;
  });
  server.listen(port,'127.0.0.1',()=>{const activePort=server.address().port;console.log('Stonic independent workspace: http://127.0.0.1:'+activePort);});
})().catch(error=>{console.error('Workspace recovery/startup failed: '+error.message);process.exitCode=1;});}
module.exports={createPreviewServer};

