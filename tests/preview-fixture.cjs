// Isolated browser QA: no real credentials, provider requests, or desktop tasks.
const {createPreviewServer}=require('../preview.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {server,workspace}=createPreviewServer({dataDir:fs.mkdtempSync(path.join(os.tmpdir(),'stonic-browser-test-')),fetchImpl:async(url,options)=>{
  if(url.includes('nasa.gov'))return new Response('<rss><channel><item><title>Local test news</title><link>https://www.nasa.gov/</link></item></channel></rss>');
  if(url.endsWith('/models'))return Response.json({data:[{id:'local-test-model'}]});
  const request=JSON.parse(options.body);const tool=request.messages.findLast(message=>message.role==='tool');
  if(!tool&&request.messages.at(-1).content==='Propose a test note')return Response.json({choices:[{message:{tool_calls:[{id:'note-test',type:'function',function:{name:'propose_note',arguments:JSON.stringify({title:'Browser test note',body:'Saved only after approval.'})}}]}}]});
  return Response.json({choices:[{message:{content:tool?'A test note is ready for your approval.':'This reply came from the isolated local test provider.'}}],usage:{total_tokens:25}});
}});
server.listen(9131,'127.0.0.1',async()=>{await fetch('http://127.0.0.1:9131/api/settings',{method:'POST',headers:{'x-workspace-token':workspace.token,'content-type':'application/json'},body:JSON.stringify({baseUrl:'http://127.0.0.1:9132/v1',apiKey:'fixture-only-not-a-real-key',model:'local-test-model'})});console.log('Browser test workspace: http://127.0.0.1:9131');});
