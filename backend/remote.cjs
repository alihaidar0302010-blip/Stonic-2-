const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const QRCode=require('qrcode');
function createRemote({root,getDevices,save,emit,isLocked,answer,realtime,endCalls,heartbeat,candidates,getInfo=()=>({})}){
  let server=null,tunnel=null,url='',mode='',link=null;const pending=new Map(),active=new Set(),rates=new Map();
  const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
  const send=(r,status,value)=>{r.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});r.end(JSON.stringify(value));};
  async function read(req){let data='';for await(const b of req){data+=b.toString();if(data.length>220000)throw new Error('Request too large.');}return JSON.parse(data||'{}');}
  function throttle(key,max=40){const t=Date.now(),v=(rates.get(key)||[]).filter(t0=>t-t0<60000);v.push(t);rates.set(key,v);if(v.length>max)throw new Error('Too many requests. Wait a minute.');}
  function device(req){const token=String(req.headers.authorization||'').replace(/^Bearer /,'');const d=getDevices().find(d=>!d.revokedAt&&d.hash===hash(token));if(!d)throw new Error('This phone is not paired.');if(isLocked())throw new Error('Unlock Stonic on the desktop first.');throttle(d.id,30);return d;}
  async function handle(req,res){try{
    const route=new URL(req.url,'http://gateway').pathname;res.setHeader('Referrer-Policy','no-referrer');
    const assets={'/':['frontend/remote/index.html','text/html'],'/phone.js':['frontend/remote/original-phone.js','text/javascript'],'/phone.css':['reference/original/electron/pwa/style.css','text/css'],'/logo.png':['reference/original/electron/pwa/logo.png','image/png'],'/icon-192.png':['reference/original/electron/pwa/icon-192.png','image/png'],'/icon-512.png':['reference/original/electron/pwa/icon-512.png','image/png'],'/manifest.json':['reference/original/electron/pwa/manifest.json','application/manifest+json'],'/sw.js':['frontend/remote/sw.js','text/javascript']};
    if(req.method==='GET'&&assets[route]){const [rel,type]=assets[route];res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});if(type==='text/css')res.end(fs.readFileSync(path.join(root,rel),'utf8').replace(/@import[^;]+;/g,''));else fs.createReadStream(path.join(root,rel)).pipe(res);return;}
    if(req.method!=='POST'){send(res,404,{error:'Not found.'});return;}
    const origin=req.headers.origin;if(origin&&new URL(origin).host!==req.headers.host){send(res,403,{error:'Cross-site request rejected.'});return;}
    throttle(req.socket.remoteAddress,80);const input=await read(req);let result;
    if(route==='/pair/request'){
      if(isLocked())throw new Error('Unlock Stonic on the desktop.');if(!link||link.expires<Date.now()||hash(String(input.secret||''))!==link.hash)throw new Error('This pairing code has expired. Generate a new one on the desktop.');
      const id=crypto.randomUUID(),claim=crypto.randomBytes(32).toString('hex');pending.set(id,{id,name:String(input.name||'Phone').slice(0,80),claimHash:hash(claim),expires:Date.now()+300000,status:'pending'});emit('remote.pair-request',{id,name:pending.get(id).name});result={id,claim};
    }else if(route==='/pair/status'){
      const p=pending.get(input.id);if(!p||p.expires<Date.now()||p.claimHash!==hash(String(input.claim||'')))throw new Error('Pairing request expired.');result={status:p.status,token:p.status==='approved'?p.token:undefined};
    }else if(route==='/chat'){const d=device(req);if(active.has(d.id))throw new Error('Wait for the current response.');active.add(d.id);try{if(!/^[a-f0-9-]{36}$/i.test(d.chatId||'')){d.chatId=crypto.randomUUID();await save();}const reply=await answer(String(input.message||'').slice(0,16000),{chatId:d.chatId,deviceId:d.id,response:res});result=reply&&typeof reply==='object'?{text:String(reply.text||''),chatId:reply.chatId||d.chatId}:{text:reply,chatId:d.chatId};}finally{active.delete(d.id);}}
    else if(route==='/voice'){const d=device(req);if(!d.voice)throw new Error('Voice is disabled for this phone.');await endCalls('phone:'+d.id);result=await realtime(input.sdp,'phone:'+d.id);}
    else if(route==='/hangup'){const d=device(req);await endCalls('phone:'+d.id,input.sessionId);result={ok:true};}
    else if(route==='/candidates'){const d=device(req);if(!d.voice||!candidates)throw new Error('Voice is unavailable for this phone.');result=await candidates(input,'phone:'+d.id);}
    else if(route==='/disconnect'){const d=device(req);await endCalls('phone:'+d.id);d.revokedAt=new Date().toISOString();await save();result={ok:true};}
    else if(route==='/ping'){const d=device(req);if(input.sessionId)heartbeat(input.sessionId,'phone:'+d.id);result={ok:true,name:d.name,...getInfo()};}
    else{send(res,404,{error:'Not found.'});return;}send(res,200,result);
  }catch(e){send(res,400,{error:e.message});}}
  const status=()=>({running:!!server,url,mode,pairingExpires:link?.expires||0,pending:[...pending.values()].filter(p=>p.status==='pending'&&p.expires>Date.now()).map(({id,name,expires})=>({id,name,expires})),tunnelRunning:!!tunnel});
  async function start(input={}){
    if(input.tunnel===true&&input.confirmed!==true)throw new Error('Approve the temporary public phone gateway.');if(server)return status();if(input.mode==='lan'&&input.confirmed!==true)throw new Error('Confirm sharing the phone gateway on your local network.');
    mode=input.mode==='lan'?'lan':'local';server=http.createServer(handle);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,mode==='lan'?'0.0.0.0':'127.0.0.1',resolve);});
    let host='127.0.0.1';if(mode==='lan'){const addr=Object.values(os.networkInterfaces()).flat().find(a=>a.family==='IPv4'&&!a.internal);if(addr)host=addr.address;}
    url='http://'+host+':'+server.address().port;
    if(input.tunnel===true){if(input.confirmed!==true)throw new Error('Approve the temporary public phone gateway.');const binary=path.join(root,'extensions','cloudflared.exe');if(!fs.existsSync(binary)){stop();throw new Error('Install the phone tunnel helper from the project setup tool first.');}
      const owner=spawn(binary,['tunnel','--url',url,'--no-autoupdate'],{windowsHide:true,stdio:['ignore','pipe','pipe']});tunnel=owner;const collect=b=>{if(tunnel!==owner)return;const match=b.toString().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);if(match){url=match[0];emit('remote.ready',status());}};owner.stdout.on('data',collect);owner.stderr.on('data',collect);owner.on('error',e=>{if(tunnel!==owner)return;tunnel=null;emit('remote.error',{message:e.message});});owner.on('exit',()=>{if(tunnel!==owner)return;tunnel=null;url='';link=null;emit('remote.closed',{});});mode='https-tunnel';
    }emit('remote.ready',status());return status();
  }
  function stop(){for(const d of getDevices())void endCalls('phone:'+d.id);tunnel?.kill();tunnel=null;server?.closeAllConnections();server?.close();server=null;url='';link=null;pending.clear();active.clear();}
  return{start,stop,status,disconnect(){link=null;pending.clear();server?.closeAllConnections();},async pair(){if(!server)throw new Error('Start the phone gateway first.');if(mode==='https-tunnel'&&!url.startsWith('https:'))throw new Error('The secure phone address is still starting.');const secret=crypto.randomBytes(32).toString('hex');link={hash:hash(secret),expires:Date.now()+300000};const address=url+'/#pair='+secret;return{url:address,qr:await QRCode.toDataURL(address,{width:320,margin:2}),expires:link.expires};},async approve({id,allow,voice=true}){const p=pending.get(id);if(!p||p.status!=='pending'||p.expires<Date.now())throw new Error('Pairing request expired.');if(!allow){p.status='declined';return{ok:true};}p.token=crypto.randomBytes(32).toString('hex');p.status='approved';getDevices().push({id:p.id,name:p.name,hash:hash(p.token),voice:voice===true,createdAt:new Date().toISOString()});await save();link=null;return{ok:true};},async revoke(id){const d=getDevices().find(d=>d.id===id);if(d){await endCalls('phone:'+d.id);}if(d)d.revokedAt=new Date().toISOString();for(const p of pending.values())if(p.id===id)p.status='declined';await save();return{ok:true};}};
}
module.exports={createRemote};
