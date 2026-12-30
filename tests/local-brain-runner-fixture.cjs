// A loopback-only runner fixture. It never loads a model or contacts a provider.
const http=require('node:http'),fs=require('node:fs');
const [port,keyFile]=process.argv.slice(2),key=fs.readFileSync(keyFile,'utf8').trim();
const server=http.createServer(async(req,res)=>{
 if(req.headers.authorization!=='Bearer '+key){res.writeHead(401);res.end('{}');return;}
 const json=value=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(value));};
 if(req.url==='/v1/models'){json({data:[{id:'stonic-local'}]});return;}
 let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw||'{}');
 if(req.url==='/apply-template'){json({prompt:JSON.stringify(body.messages)});return;}
 if(req.url==='/tokenize'){json({tokens:new Array(Math.ceil(body.content.length/2)).fill(1)});return;}
 if(req.url==='/v1/chat/completions'){
  const input=JSON.stringify(body.messages);res.setHeader('content-type','text/event-stream');
  if(input.includes('EMPTY')){res.end('data: [DONE]\n\n');return;}
  if(input.includes('BROKEN')){res.end('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n');return;}
  const frames=['data: '+JSON.stringify({choices:[{delta:{content:'Local '}}]})+'\r\n\r\n','data: '+JSON.stringify({choices:[{delta:{content:'answer'},finish_reason:'stop'}],usage:{prompt_tokens:12,completion_tokens:2}})+'\n\n','data: [DONE]\n\n'];
  for(const frame of frames){if(res.destroyed)break;res.write(frame);await new Promise(resolve=>setTimeout(resolve,input.includes('SLOW')?600:5));}
  res.end();return;
 }
 res.writeHead(404);res.end('{}');
});server.listen(Number(port),'127.0.0.1');
