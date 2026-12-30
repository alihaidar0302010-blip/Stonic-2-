const fs=require('node:fs'),path=require('node:path');
const prefixes=['_next','audio','characters','fonts','maps','sprites','tilesets','ui'];
function createOriginalTownUi(root){
 const bundle=path.join(root,'runtime','desktop','resources','agent-town-dist');
 function adapt(source){for(const prefix of prefixes)source=source.replaceAll('/'+prefix+'/','/__town/'+prefix+'/');return source;}
 return{handle(req,res,pathname,token){
  if(!pathname.startsWith('/__town/'))return false;
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return true;}
  const page=pathname==='/__town/'||pathname==='/__town/index.html';
  let file;
  if(page)file=path.join(bundle,'.next','server','app','index.html');
  else if(pathname.startsWith('/__town/_next/static/'))file=path.resolve(bundle,'.next','static',pathname.slice('/__town/_next/static/'.length));
  else{const relative=pathname.slice('/__town/'.length);if(!prefixes.slice(1).some(prefix=>relative.startsWith(prefix+'/'))){res.writeHead(404);res.end();return true;}file=path.resolve(bundle,'public',relative);}
  const allowedRoot=page?path.join(bundle,'.next','server','app'):pathname.startsWith('/__town/_next/')?path.join(bundle,'.next','static'):path.join(bundle,'public');
  const relative=path.relative(allowedRoot,file);
  if(relative.startsWith('..')||path.isAbsolute(relative)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return true;}
  const ext=path.extname(file),types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.woff2':'font/woff2','.woff':'font/woff','.mp3':'audio/mpeg','.ogg':'audio/ogg','.wav':'audio/wav','.svg':'image/svg+xml'};
  // The shipped Next server and its CLI fallbacks never run. Only static
  // client assets and the Stonic-owned gateway adapter are served here.
  let content=fs.readFileSync(file);
  if(['.html','.js','.css','.json'].includes(ext))content=Buffer.from(adapt(content.toString('utf8')));
  if(page)content=Buffer.from(content.toString().replace('<head>','<head><meta name="workspace-token" content="'+token+'"><script src="/__demo/original-town-gateway.js"></script>'));
  res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(page?{'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'"}:{})});res.end(req.method==='HEAD'?undefined:content);return true;
 }};
}
module.exports={createOriginalTownUi};
