const http=require('node:http');
const crypto=require('node:crypto');
// A dedicated loopback capability for the Python voice engine: text turns only.
// OAuth credentials remain in Stonic's provider; the engine sees a separate key.
function createVoiceBrainBridge({complete,isLocked=()=>false}){
  let server,starting,secret='',conversation={};const turns=new Set();
  const json=(res,status,data)=>{if(!res.destroyed&&!res.writableEnded){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));}};
  function cancel(){for(const controller of turns)controller.abort();turns.clear();}
  async function start(){
    if(server?.listening)return connection();if(starting)return starting;
    secret=crypto.randomBytes(32).toString('hex');
    server=http.createServer(async(req,res)=>{
      const bearer=String(req.headers.authorization||''),expected='Bearer '+secret;
      if(req.headers.host!=='127.0.0.1:'+server?.address()?.port||req.headers.origin||req.method!=='POST'||req.url!=='/v1/chat/completions'||Buffer.byteLength(bearer)!==Buffer.byteLength(expected)||!crypto.timingSafeEqual(Buffer.from(bearer),Buffer.from(expected)))return json(res,403,{error:{message:'Voice bridge access denied.'}});
      const controller=new AbortController();turns.add(controller);res.once('close',()=>{if(!res.writableEnded)controller.abort();});let streaming=false;
      const send=data=>{if(!res.destroyed&&!res.writableEnded)res.write('data: '+JSON.stringify(data)+'\n\n');};
      try{
        if(isLocked())throw Object.assign(new Error('Unlock Stonic to use voice.'),{status:423});
        if(turns.size>2)throw Object.assign(new Error('A voice turn is already running.'),{status:429});
        let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>1000000)throw Object.assign(new Error('Voice context is too large.'),{status:413});chunks.push(chunk);}
        let input;try{input=JSON.parse(Buffer.concat(chunks).toString());}catch{throw Object.assign(new Error('Invalid voice context.'),{status:400});}
        if(!Array.isArray(input.messages)||input.messages.length>200)throw Object.assign(new Error('Voice messages are required.'),{status:400});
        const messages=input.messages.filter(m=>['system','developer','user','assistant'].includes(m.role)&&typeof m.content==='string').map(m=>({role:m.role,content:m.content.slice(0,30000)}));
        if(!messages.length)throw Object.assign(new Error('Voice messages are empty.'),{status:400});
        const id='voice-'+crypto.randomUUID(),created=Math.floor(Date.now()/1000);let emitted=false;
        if(input.stream===true){streaming=true;res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive'});res.flushHeaders();}
        const result=await complete(messages,{...conversation,signal:controller.signal,reasoningEffort:['low','medium','high'].includes(input.reasoning_effort)?input.reasoning_effort:'low',onDelta:streaming?text=>{emitted=true;send({id,object:'chat.completion.chunk',created,model:input.model||'stonic',choices:[{index:0,delta:{content:text},finish_reason:null}]});}:undefined});
        controller.signal.throwIfAborted();if(isLocked())throw new Error('Stonic was locked during this turn.');
        if(streaming){if(!emitted)send({id,object:'chat.completion.chunk',created,model:input.model||'stonic',choices:[{index:0,delta:{content:result.content||''},finish_reason:null}]});send({id,object:'chat.completion.chunk',created,model:input.model||'stonic',choices:[{index:0,delta:{},finish_reason:'stop'}]});res.end('data: [DONE]\n\n');}
        else json(res,200,{id,object:'chat.completion',created,choices:[{index:0,message:{role:'assistant',content:result.content||''},finish_reason:'stop'}]});
      }catch(error){const data={error:{message:controller.signal.aborted?'Voice response stopped.':String(error.message||'Voice response failed.').slice(0,800),type:'voice_provider_error',code:error.code||'voice_provider_error'}};if(streaming){send(data);res.end();}else json(res,error.status||502,data);}
      finally{turns.delete(controller);}
    });server.requestTimeout=30000;
    const listener=server;
    starting=new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',()=>{if(server!==listener){listener.close();reject(new Error('Voice startup was stopped.'));return;}resolve(connection());});});
    try{return await starting;}finally{starting=null;}
  }
  function connection(){return{url:'http://127.0.0.1:'+server.address().port+'/v1',token:secret};}
  function stop(){cancel();const previous=server;server=null;secret='';if(previous){previous.close();previous.closeAllConnections();}}
  return{start,cancel,stop,setConversation(value={}){conversation=/^[a-f0-9-]{36}$/i.test(value.chatId||'')?{chatId:value.chatId}:{};}};
}
module.exports={createVoiceBrainBridge};
