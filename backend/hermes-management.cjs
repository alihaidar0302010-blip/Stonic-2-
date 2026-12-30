'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const idPattern=/^[a-zA-Z0-9_-]{1,60}$/;
function normalizeServer(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||!idPattern.test(input.id||''))throw new Error('Give the MCP server an ID using letters, numbers, dashes or underscores.');
 const allowed=['id','name','transport','command','args','url','envNames','enabled'];if(Object.keys(input).some(k=>!allowed.includes(k)))throw new Error('Use only the supported MCP configuration fields. Keep credentials in environment variables.');
 const server={id:input.id,name:String(input.name||input.id).trim().slice(0,100),transport:input.transport||'stdio',enabled:input.enabled===true};
 if(!['stdio','http','sse'].includes(server.transport))throw new Error('Choose stdio, HTTP or SSE transport.');
 if(server.transport==='stdio'){
  if(typeof input.command!=='string'||!input.command.trim()||input.command.length>500||/[\x00-\x1f]/.test(input.command)||input.command.startsWith('-')||input.command.startsWith('/'))throw new Error('Choose a local MCP executable or command.');
  server.command=input.command.trim();server.args=input.args??[];
  if(!Array.isArray(server.args)||server.args.length>60||server.args.some(a=>typeof a!=='string'||a.length>2000||/[\x00-\x1f]/.test(a)))throw new Error('Arguments must be a JSON array of short strings.');
  if(server.args.some(a=>/(?:^|[-_])(?:api[-_]?key|password|secret|access[-_]?token|token|authorization)(?:\s*=|$)|\bBearer\s+[A-Za-z0-9]/i.test(a)))throw new Error('Keep credentials in environment variables, not command arguments.');
 }else{
  let url;try{url=new URL(input.url);}catch{throw new Error('Enter the MCP server URL.');}
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.protocol==='http:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw new Error('Use HTTPS or local HTTP without embedded credentials, query strings or fragments.');
  server.url=url.href;
 }
 server.envNames=input.envNames??[];
 if(!Array.isArray(server.envNames)||server.envNames.length>30||server.envNames.some(n=>typeof n!=='string'||!(/^[A-Z_][A-Z0-9_]{0,80}$/).test(n)))throw new Error('Enter environment variable names, never their secret values.');
 server.envNames=[...new Set(server.envNames)];return server;
}
function createHermesManagement({root,dataDir,getRuntimeStatus=()=>({}),syncImpl}={}){
 const home=path.join(dataDir,'hermes-agent'),file=path.join(home,'stonic-managed-mcp.json'),python=path.join(root,'runtime/desktop/resources/hermes-runtime/python/python.exe'),packages=path.join(root,'runtime/desktop/resources/hermes-runtime/venv/Lib/site-packages'),helper=path.join(root,'backend/hermes-config-worker.py');let sequence=Promise.resolve();const checks=new Map();
 function read(){if(!fs.existsSync(file))return{version:1,servers:[]};const value=JSON.parse(fs.readFileSync(file,'utf8'));if(value.version!==1||!Array.isArray(value.servers))throw new Error('The saved MCP configuration needs repair; it was preserved.');return value;}
 function write(value){fs.mkdirSync(home,{recursive:true});const temporary=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(temporary,JSON.stringify(value,null,2),{mode:0o600,flag:'wx'});fs.renameSync(temporary,file);}
 function sync(next,previous){const payload={servers:next.servers,previousIds:previous.servers.map(s=>s.id)};if(syncImpl)return syncImpl(payload);if(!fs.existsSync(python)||!fs.existsSync(helper))throw new Error('The bundled Hermes configuration runtime is unavailable.');try{execFileSync(python,['-I','-B',helper,packages,home],{input:JSON.stringify(payload),encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:200000});}catch{throw new Error('Hermes MCP settings could not be synchronized. The previous configuration was preserved.');}}
 function change(update){const pending=sequence.catch(()=>{}).then(async()=>{const previous=read(),next=update(structuredClone(previous));await sync(next,previous);try{write(next);}catch(cause){try{await sync(previous,next);}catch{}throw new Error('The MCP registry could not be saved; review the isolated Hermes configuration before enabling servers.');}checks.clear();return status();});sequence=pending;return pending;}
 function checkServer(id){const server=read().servers.find(s=>s.id===id);if(!server)throw new Error('MCP server not found.');const missing=server.envNames.filter(name=>!process.env[name]);let executable=true;
  if(server.transport==='stdio'){try{if(path.isAbsolute(server.command))executable=fs.existsSync(server.command)&&fs.statSync(server.command).isFile();else execFileSync(process.platform==='win32'?'where.exe':'which',[server.command],{windowsHide:true,stdio:'ignore',timeout:3000});}catch{executable=false;}}
  const installed=(fs.existsSync(path.join(root,'extensions/hermes-mcp/mcp'))||fs.existsSync(path.join(packages,'mcp'))),ok=installed&&executable&&!missing.length;
  const result={id,ok,state:ok?'configured':'setup',checkedAt:new Date().toISOString(),connected:false,detail:!installed?'The bundled MCP SDK is unavailable.':!executable?'The configured executable was not found.':missing.length?'Missing environment variables: '+missing.join(', '):'Configuration checked. Connection and tools are discovered when the next Hermes task starts.',missingEnvironment:missing};checks.set(id,result);return result;
 }
 function status(){const value=read(),runtime=getRuntimeStatus(),tools=runtime.nativeTools||[];return{servers:value.servers.map(server=>({...server,connection:(runtime.mcpServers||[]).find(item=>item.name===server.id)||null,check:checks.get(server.id)||{ok:false,state:'not-checked',connected:false,detail:'Saved configuration. Use Check configuration to verify local requirements.'}})),runtime:{installed:runtime.available===true,version:runtime.version||'',nativeToolCount:runtime.nativeToolCount||0,lastCompletedAt:runtime.lastCompletedAt||null},note:'Installed, configured and connected are separate states. Server configuration checks do not start commands or make network requests. Enabled servers request a connection review with the next Hermes task; each discovered tool action still needs its own review.',discoveredTools:tools.map(t=>({name:String(t.name||''),description:String(t.description||'').slice(0,600)}))};}
 return{status,checkServer,connectionRequests:()=>read().servers.filter(server=>server.enabled===true).map(normalizeServer),saveServer(input){const server=normalizeServer(input);return change(value=>{const prior=value.servers.find(s=>s.id===server.id);server.createdAt=prior?.createdAt||new Date().toISOString();server.updatedAt=new Date().toISOString();value.servers=value.servers.filter(s=>s.id!==server.id);value.servers.push(server);if(value.servers.length>30)throw new Error('Keep at most 30 managed MCP servers.');return value;});},removeServer(id){if(!idPattern.test(id||''))throw new Error('Invalid MCP server ID.');return change(value=>{if(!value.servers.some(s=>s.id===id))throw new Error('MCP server not found.');value.servers=value.servers.filter(s=>s.id!==id);return value;});}};
}
module.exports={createHermesManagement,normalizeServer};
