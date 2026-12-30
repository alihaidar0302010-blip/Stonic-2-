function createEventBus(){
  let sequence=0;const events=[],clients=new Set(),listeners=new Set();
  const frame=event=>'id: '+event.id+'\ndata: '+JSON.stringify(event)+'\n\n';
  function emit(type,data={}){const event={id:++sequence,type,data,at:new Date().toISOString()};events.push(event);if(events.length>300)events.shift();const line=frame(event);for(const client of clients){if(client.destroyed||client.writableEnded)continue;try{client.write(line);}catch{client.destroy();}}for(const listener of listeners){try{listener(event);}catch{}}return event;}
  function stream(req,res){
    const supplied=req.headers['last-event-id'],header=Number(supplied),cursor=supplied===undefined?sequence:Number.isSafeInteger(header)&&header>=0?(header>sequence?0:header):sequence;
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});
    clients.add(res);
    const cleanup=()=>{clearInterval(heartbeat);clients.delete(res);};
    const heartbeat=setInterval(()=>{if(!res.destroyed&&!res.writableEnded){try{res.write(': heartbeat\n\n');}catch{res.destroy();}}},20000);heartbeat.unref();
    res.once('close',cleanup);res.once('error',cleanup);
    res.write(': connected\n\n');
    for(const event of events)if(event.id>cursor&&!res.destroyed&&!res.writableEnded)res.write(frame(event));
  }
  return{emit,stream,since:id=>events.filter(event=>event.id>Number(id||0)),subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener);},close(){for(const client of clients)client.end();clients.clear();listeners.clear();}};
}
module.exports={createEventBus};
