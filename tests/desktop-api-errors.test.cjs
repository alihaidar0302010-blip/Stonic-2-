'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const file=process.env.STONIC_DESKTOP_SOURCE||path.join(__dirname,'../desktop/main.cjs');
const source=fs.readFileSync(file,'utf8');
function between(start,end){const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,'The production desktop action must exist');return source.slice(a,b);}
const callCode=between('async function call(', 'function show(');
const notesCode=between("  if(action==='notes/open-folder')", "  if(action==='skills/open-folder')");
const updateCode=between("  if(action==='update/download')", "  throw new Error('Unknown desktop action.');");
const plain=value=>JSON.parse(JSON.stringify(value));
function fixture(responder){
 const requests=[],opened=[],downloads=[],prompts=[],checks=[];
 const scope={URL,Error,path,origin:'http://127.0.0.1:45678',token:'fixture-token',secret:'fixture-native-secret',root:'fixture-root',main:{},app:{getVersion:()=> '0.1.8'},
  fetch:async(url,options)=>{const route=url.split('/api/')[1],request={route,method:options.method,headers:options.headers,...(options.body?{body:JSON.parse(options.body)}:{})};requests.push(request);const reply=await responder(request);assert.ok(reply,'Every desktop fixture request must be handled');return new Response(JSON.stringify(reply.body),{status:reply.status||200,headers:{'Content-Type':'application/json'}});},
  shell:{openPath:async folder=>{opened.push(folder);return'';}},
  checkUpdate:async(settings,version)=>{checks.push({settings,version});return{version:'0.2.0',url:'https://updates.example/fixture.zip',available:true};},
  downloadUpdate:async(manifest,directory)=>{downloads.push({manifest,directory});return{path:'fixture-verified.zip'};},
  dialog:{showMessageBox:async(_main,options)=>{prompts.push(options);return{response:0};}}
 };
 vm.runInNewContext(callCode+'\nasync function invoke(action,input={}){\n'+notesCode+'\n'+updateCode+'\n}\nglobalThis.fixture={call,invoke};',scope,{filename:'production-desktop-actions.fixture.cjs'});
 return{...scope.fixture,requests,opened,downloads,prompts,checks};
}
test('desktop requests preserve authenticated GET/POST contracts and successful data',async()=>{
 const f=fixture(request=>({body:{ok:true,route:request.route}}));
 assert.deepEqual(plain(await f.call('features/status')),{ok:true,route:'features/status'});
 await f.call('notes/folders/open',{path:'fixture-folder'});
 assert.deepEqual(f.requests.map(r=>r.method),['GET','POST']);
 assert.deepEqual(f.requests[1].body,{path:'fixture-folder'});
 assert.equal(f.requests[1].headers['x-workspace-token'],'fixture-token');
 assert.equal(f.requests[1].headers['x-native-secret'],'fixture-native-secret');
});
test('rejected note-folder validation prevents opening any native folder',async()=>{
 const f=fixture(()=>({status:403,body:{error:'Only a registered note folder may be opened.'}}));
 await assert.rejects(f.invoke('notes/open-folder',{path:'unregistered-fixture'}),/registered note folder/);
 assert.deepEqual(f.opened,[]);
});
test('validated note folder opens exactly the path returned by the backend',async()=>{
 const f=fixture(()=>({body:{path:'validated-fixture-folder'}}));
 assert.deepEqual(plain(await f.invoke('notes/open-folder',{path:'requested-fixture-folder'})),{ok:true});
 assert.deepEqual(f.opened,['validated-fixture-folder']);
});
test('failed recovery backup blocks the update download after its review',async()=>{
 const f=fixture(request=>request.route==='features/status'?{body:{settings:{}}}:{status:409,body:{error:'Finish the active response, task or call before making a recovery point.'}});
 await assert.rejects(f.invoke('update/download'),/Finish the active response/);
 assert.equal(f.prompts.length,1);
 assert.equal(f.requests.at(-1).route,'features/backups');
 assert.deepEqual(f.downloads,[]);
});
test('failed settings read cannot continue to update review or download',async()=>{
 const f=fixture(()=>({status:503,body:{error:'Workspace is temporarily unavailable.'}}));
 await assert.rejects(f.invoke('update/download'),/temporarily unavailable/);
 assert.deepEqual(f.checks,[]);
 assert.deepEqual(f.prompts,[]);
 assert.deepEqual(f.downloads,[]);
});
test('successful recovery backup permits download and keeps its recovery identifier',async()=>{
 const f=fixture(request=>request.route==='features/status'?{body:{settings:{}}}:{body:{backup:{id:'backup-fixture-verified'}}});
 const result=await f.invoke('update/download');
 assert.deepEqual(plain(result),{path:'fixture-verified.zip',recoveryBackup:'backup-fixture-verified'});
 assert.equal(f.downloads.length,1);
 assert.equal(f.requests.at(-1).route,'features/backups');
});
