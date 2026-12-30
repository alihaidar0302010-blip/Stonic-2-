const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const {randomUUID}=require('node:crypto');
const {createPreviewServer}=require('../preview.cjs');
const reply=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
async function setup(t,fetchImpl,initialState){
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-workspace-test-'));
  if(initialState)await fs.writeFile(path.join(dataDir,'workspace.json'),JSON.stringify(initialState));
  const instance=createPreviewServer({dataDir,fetchImpl});instance.server.listen(0,'127.0.0.1');await once(instance.server,'listening');
  const url='http://127.0.0.1:'+instance.server.address().port;
  const html=await(await fetch(url)).text();const token=html.match(/name="workspace-token" content="([a-f0-9]+)"/)[1];
  const request=async(route,method='GET',body,headers={})=>{const response=await fetch(url+'/api/'+route,{method,headers:{'x-workspace-token':token,'content-type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})});return{status:response.status,data:await response.json()};};
  t.after(async()=>{await instance.workspace.close();instance.server.closeAllConnections();await new Promise(resolve=>instance.server.close(resolve));await instance.workspace.flush();/* Keep isolated test fixtures in the OS temporary directory. */});
  return{...instance,url,request,dataDir};
}
test('explicit screen commands work without an AI key and emit local navigation',async t=>{
  const app=await setup(t,async()=>{throw new Error('A local screen command must not call a model provider.');});
  const events=[];app.workspace.features.events.subscribe(event=>events.push(event));
  const opened=await app.request('chat','POST',{message:'Open the God Eye.'});
  assert.equal(opened.status,200,JSON.stringify(opened.data));assert.equal(opened.data.message.content,'Opening God’s Eye View.');
  assert.ok(events.some(event=>event.type==='assistant.command'&&event.data.command==='god_eye'));
  const voice=await app.request('chat','POST',{message:'Open voice engine settings.'});
  assert.equal(voice.status,200);assert.ok(events.some(event=>event.type==='assistant.command'&&event.data.command==='voice_engine'));
});

test('long chats compact old turns in the background and restore the summary on the next request',async t=>{
  const messages=Array.from({length:100},(_,index)=>({id:'seed-'+index,role:index%2?'assistant':'user',content:index%2?'A helpful reply.':'The user prefers concise answers and wants the project kept organized.',createdAt:new Date(1700000000000+index*1000).toISOString()}));
  const initialState={chats:[{id:'long-chat',title:'Long chat',messages,createdAt:new Date(1700000000000).toISOString(),updatedAt:new Date(1700000000000).toISOString()}]};
  const requests=[];const app=await setup(t,async(url,options)=>{const payload=JSON.parse(options.body);requests.push(payload);const isSummary=JSON.stringify(payload.messages).includes('Summarize these earlier turns');return reply({choices:[{message:{content:isSummary?'The user prefers concise answers and wants the project kept organized.':''}}]});},initialState);
  await app.request('settings','POST',{apiKey:'mock-key',model:'fixture-model'});
  const first=await app.request('chat','POST',{chatId:'long-chat',message:'Please remember my project preference.'});assert.equal(first.status,200);
  let saved;for(let i=0;i<100;i++){saved=(await app.request('state')).data.chats[0];if((saved.continuity?.coveredMessages||0)>=48)break;await new Promise(resolve=>setTimeout(resolve,20));}
  assert.match(saved.continuity?.summary||'',/prefers concise answers/);assert.equal(saved.continuity.coveredMessages,48);
  const summaries=requests.filter(payload=>payload.messages.some(message=>message.role==='user'&&String(message.content).includes('"olderTurns"')));
  assert.equal(summaries.length,3);assert.deepEqual(summaries.map(payload=>JSON.parse(payload.messages.at(-1).content).olderTurns.length),[16,16,16]);
  const beforeSecond=requests.length;const second=await app.request('chat','POST',{chatId:'long-chat',message:'What response style do I prefer?'});assert.equal(second.status,200);
  const conversationRequest=requests.slice(beforeSecond).find(payload=>payload.messages.at(-1)?.role==='user');
  assert.ok(conversationRequest);assert.match(conversationRequest.messages[0].content,/Earlier chat continuity summary/);assert.match(conversationRequest.messages[0].content,/prefers concise answers/);
  assert.ok(conversationRequest.messages.filter(message=>['user','assistant'].includes(message.role)).length<=48);
});

test('local access protection, persistent notes, trash recovery, and encrypted key recovery',async t=>{
  const app=await setup(t,async()=>reply({choices:[{message:{content:'ok'}}]}));
  assert.equal((await fetch(app.url+'/api/state')).status,401);
  assert.equal((await app.request('state','GET',null,{origin:'https://other.example'})).status,403);
  assert.equal((await app.request('chat','POST',{message:'hello'})).status,409);
  const created=await app.request('notes','POST',{title:'Persistent note',body:'My saved text'});const id=created.data.item.id;
  await app.request('notes/'+id,'DELETE');assert.ok((await app.request('state')).data.notes[0].deletedAt);
  await app.request('notes/'+id+'/restore','POST',{});assert.equal((await app.request('state')).data.notes[0].deletedAt,null);
  await app.request('settings','POST',{apiKey:'mock-secret-not-a-real-key',model:'fixture-model'});
  const exported=JSON.stringify((await app.request('export')).data);assert.ok(!exported.includes('mock-secret-not-a-real-key'));
  const saved=await fs.readFile(path.join(app.dataDir,'workspace.json'),'utf8');assert.ok(!saved.includes('mock-secret-not-a-real-key'));
  const reopened=require('../backend/workspace.cjs').createWorkspace({dataDir:app.dataDir});t.after(()=>reopened.close());assert.equal(reopened.publicState().notes[0].body,'My saved text');assert.equal(reopened.publicState().settings.hasKey,true);
});
test('provider chat, opt-in context, tool proposals and explicit approval',async t=>{
  let mode='normal',turn=0;const requests=[];
  const app=await setup(t,async(url,options)=>{
    if(url.endsWith('/models'))return reply({data:[{id:'fixture-model'}]});
    const input=JSON.parse(options.body);requests.push(input);
    if(mode==='proposal'&&turn++===0)return reply({choices:[{message:{content:null,tool_calls:[{id:'call-note',type:'function',function:{name:'propose_note',arguments:JSON.stringify({title:'Proposed note',body:'Only after approval'})}}]}}]});
    return reply({choices:[{message:{content:'Real mock-provider response'}}],usage:{total_tokens:23}});
  });
  await app.request('settings','POST',{apiKey:'mock-key',model:'fixture-model'});
  await app.request('memories','POST',{text:'PRIVATE MEMORY SENT ONLY WITH OPT IN'});await app.request('notes','POST',{title:'Private note',body:'private-notes-body'});
  await app.request('chat','POST',{message:'hello',attachments:[{type:'image',name:'test.png',data:'data:image/png;base64,aGVsbG8='}]});
  assert.equal(requests[0].max_completion_tokens,2048);assert.ok(!JSON.stringify(requests[0]).includes('PRIVATE MEMORY'));assert.ok(!requests[0].tools.some(tool=>tool.function.name==='search_notes'));assert.equal(requests[0].messages.at(-1).content[1].type,'image_url');
  assert.equal((await app.request('models')).data.models[0].id,'fixture-model');
  mode='proposal';const result=await app.request('chat','POST',{message:'Propose a note'});assert.equal(result.status,200);const action=result.data.message.actions[0];assert.equal(action.status,'pending');assert.equal(result.data.state.notes.length,1);
  const approved=await app.request('approve','POST',{id:action.id,approve:true});assert.equal(approved.data.notes.length,2);assert.equal(approved.data.notes[0].body,'Only after approval');assert.equal((await app.request('approve','POST',{id:action.id,approve:true})).status,404);
  await app.request('settings','POST',{shareMemory:true,shareNotes:true,baseUrl:'https://compatible.example/v1'});assert.equal((await app.request('state')).data.settings.hasKey,false);await app.request('settings','POST',{apiKey:'new-provider-mock-key'});await app.request('chat','POST',{message:'Use approved context'});const last=requests.at(-1);assert.ok(last.messages[0].content.includes('PRIVATE MEMORY'));assert.ok(last.tools.some(tool=>tool.function.name==='search_notes'));assert.equal(last.max_tokens,2048);
  const chatId=result.data.chatId;await app.request('chats/'+chatId,'DELETE');await app.request('chats/'+chatId+'/restore','POST',{});assert.equal((await app.request('state')).data.chats.find(chat=>chat.id===chatId).deletedAt,null);
});
test('first response cancellation and actual asynchronous agent result',async t=>{
  let entered;let mode='hang';const started=new Promise(resolve=>entered=resolve);
  const app=await setup(t,async(url,options)=>{if(mode==='hang'){entered();return new Promise((resolve,reject)=>{options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});});}return reply({choices:[{message:{content:'Completed fixture task'}}]});});
  await app.request('settings','POST',{apiKey:'mock-key',model:'fixture-model'});
  const chatId=randomUUID(),pending=app.request('chat','POST',{chatId,message:'Waiting response'});await started;
  assert.equal((await app.request('cancel','POST',{id:chatId})).data.stopped,true);const stopped=await pending;assert.equal(stopped.status,499);assert.equal(stopped.data.chatId,chatId);assert.equal(stopped.data.error,'Response stopped.');
  mode='normal';const task=await app.request('tasks','POST',{agent:'Alice',prompt:'Make a plan'});assert.equal(task.status,202);
  let saved;for(let i=0;i<40;i++){saved=(await app.request('state')).data.tasks.find(item=>item.id===task.data.task.id);if(saved.status==='done')break;await new Promise(resolve=>setTimeout(resolve,25));}
  assert.equal(saved.status,'done');assert.equal(saved.result,'Completed fixture task');
  assert.equal((await app.request('computer/run','POST',{task:'test',confirmed:false})).status,500);
});
test('document parsing, transcription multipart, and provider error redaction',async t=>{
  let mode='audio';const app=await setup(t,async(url,options)=>{if(mode==='error')return new Response(JSON.stringify({error:{message:'Bad mock-secret-key'}}),{status:401});assert.ok(options.body instanceof FormData);assert.equal(options.body.get('model'),'fixture-speech');assert.equal(options.body.get('file').name,'recording.webm');return reply({text:'A real mock transcription'});});
  const parse=async(name,buffer)=>app.request('parse-file','POST',{name,data:Buffer.from(buffer).toString('base64')});
  assert.equal((await parse('example.txt','Readable text')).data.text,'Readable text');
  const ExcelJS=require('exceljs'),book=new ExcelJS.Workbook();book.addWorksheet('Data').addRow(['Workbook text',12]);const xlsx=await parse('example.xlsx',await book.xlsx.writeBuffer());assert.equal(xlsx.status,200);assert.ok(xlsx.data.text.includes('Workbook text'));
  const JSZip=require('jszip'),zip=new JSZip();zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Document text</w:t></w:r></w:p></w:body></w:document>');const docx=await parse('example.docx',await zip.generateAsync({type:'nodebuffer'}));assert.equal(docx.status,200);assert.ok(docx.data.text.includes('Document text'));
  // Build a small, valid one-page PDF without a fixture file or external service.
  const stream='BT /F1 18 Tf 50 700 Td (PDF text) Tj ET';const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];let pdf='%PDF-1.4\n',offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}const xref=Buffer.byteLength(pdf);pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';const parsedPdf=await parse('example.pdf',pdf);assert.equal(parsedPdf.status,200,JSON.stringify(parsedPdf.data));assert.ok(parsedPdf.data.text.includes('PDF text'));
  await app.request('settings','POST',{apiKey:'mock-secret-key',model:'fixture-chat',speechModel:'fixture-speech'});const audio=await app.request('transcribe','POST',{audio:Buffer.from('fake audio').toString('base64'),mime:'audio/webm'});assert.equal(audio.data.text,'A real mock transcription');
  mode='error';const failed=await app.request('chat','POST',{message:'Trigger provider error'});assert.equal(failed.status,502);assert.ok(!JSON.stringify(failed.data).includes('mock-secret-key'));assert.ok(!JSON.stringify((await app.request('export')).data).includes('mock-secret-key'));
});
