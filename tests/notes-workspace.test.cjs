'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const sourceRoot=process.env.STONIC_SOURCE_ROOT||path.resolve(__dirname,'..'),{createPreviewServer}=require(path.join(sourceRoot,'preview.cjs'));
async function fixture(t,{registry}={}){
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-notes-workspace-')),dataDir=path.join(base,'workspace'),folder=path.join(base,'source-notes'),other=path.join(base,'unregistered');
 await Promise.all([dataDir,folder,other].map(dir=>fs.mkdir(dir,{recursive:true})));
 if(registry!==undefined)await fs.writeFile(path.join(dataDir,'notes-folders.json'),registry);
 const create=()=>createPreviewServer({dataDir,fetchImpl:async()=>{throw Error('External providers are disabled in this notes fixture.');},localBrainFactory:()=>({status:()=>({installed:false,ready:false,busy:false}),start:async()=>({ready:false}),close:async()=>{},complete:async()=>{throw Error('This notes fixture must not call a model.');}})});
 let instance=create(),closed=false;
 async function listen(){await new Promise((resolve,reject)=>{instance.server.once('error',reject);instance.server.listen(0,'127.0.0.1',resolve);});closed=false;}
 async function close(){if(closed)return;closed=true;await instance.workspace.close();instance.server.closeAllConnections();await new Promise(resolve=>instance.server.close(resolve));await instance.workspace.flush();}
 await listen();t.after(async()=>{await close();await fs.rm(base,{recursive:true,force:true});});
 async function request(route,body,method,headers={}){const response=await fetch('http://127.0.0.1:'+instance.server.address().port+'/api/'+route,{method:method||(body===undefined?'GET':'POST'),headers:{'x-workspace-token':instance.workspace.token,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:response.status,data:await response.json()};}
 async function api(route,body,method){const result=await request(route,body,method);assert.equal(result.status,200,JSON.stringify(result.data));return result.data;}
 return{base,dataDir,folder,other,request,api,async reopen(){await close();instance=create();await listen();}};
}
test('note-folder routes require the existing workspace token and reject cross-origin requests',async t=>{
 const f=await fixture(t);
 for(const [route,body,method]of [['notes/folders',undefined,'GET'],['notes/folders/register',{path:f.folder},'POST'],['notes/folders/import',{id:'00000000-0000-0000-0000-000000000000'},'POST'],['notes/folders/open',{path:f.other},'POST'],['notes/folders', {items:[]},'PUT']]){
  assert.equal((await f.request(route,body,method,{'x-workspace-token':''})).status,401,route);
 }
 assert.equal((await f.request('notes/folders',undefined,'GET',{origin:'https://other.example'})).status,403);
 assert.equal((await f.api('notes/folders')).items.length,0);
});
test('explicit note imports keep stable IDs and protect local edits and trashed notes on re-import',async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.folder,'one.md'),'Original source body.');await fs.writeFile(path.join(f.folder,'two.txt'),'Second source body.');
 const {item:folder}=await f.api('notes/folders/register',{path:f.folder,name:'Fixture notes'});assert.ok(folder.id);
 assert.equal((await f.api('state')).notes.length,0,'Registration must not read or import the source folder');
 const imported=await f.api('notes/folders/import',{id:folder.id});assert.equal(imported.added,2);assert.equal(imported.sourceUnchanged,true);
 let notes=(await f.api('state')).notes,one=notes.find(n=>n.source.path==='one.md'),two=notes.find(n=>n.source.path==='two.txt');
 assert.equal(one.source.folderId,folder.id);assert.match(one.source.sha256,/^[a-f0-9]{64}$/);
 assert.equal((await f.api('notes/folders/import',{id:folder.id})).unchanged,2);assert.equal((await f.api('state')).notes.length,2);
 await f.api('notes/'+one.id,{body:'Edited only in Stonic.'},'PUT');await f.api('notes/'+two.id,undefined,'DELETE');
 await fs.writeFile(path.join(f.folder,'one.md'),'A changed source body.');await fs.writeFile(path.join(f.folder,'two.txt'),'A changed second source body.');
 const result=await f.api('notes/folders/import',{id:folder.id});assert.equal(result.added,0);assert.equal(result.updated,0);assert.deepEqual(result.conflicts.map(c=>c.reason).sort(),['in-trash','local-edits']);
 notes=(await f.api('state')).notes;one=notes.find(n=>n.id===one.id);two=notes.find(n=>n.id===two.id);
 assert.equal(one.body,'Edited only in Stonic.');assert.equal(one.source.folderId,folder.id,'Normal note edits preserve import provenance');assert.ok(two.deletedAt);
 assert.equal(await fs.readFile(path.join(f.folder,'one.md'),'utf8'),'A changed source body.','Stonic must never write back to source files');
});
test('registered folder opening is exact and removing a registration keeps imported notes',async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.folder,'kept.md'),'Keep this imported note.');const {item}=await f.api('notes/folders/register',{path:f.folder});await f.api('notes/folders/import',{id:item.id});
 const notes=(await f.api('state')).notes;assert.equal(notes.length,1);
 assert.equal((await f.api('notes/folders/open',{path:f.folder})).path,await fs.realpath(f.folder));
 const registry=await f.api('notes/folders');assert.equal((await f.api('notes/folders/open',{path:registry.notesPath})).path,await fs.realpath(registry.notesPath));
 assert.equal((await f.request('notes/folders/open',{path:f.other})).status,400);
 await f.api('notes/folders/'+item.id,undefined,'DELETE');assert.equal((await f.api('notes/folders')).items.length,0);
 assert.equal((await f.request('notes/folders/open',{path:f.folder})).status,400);
 assert.equal((await f.api('state')).notes[0].id,notes[0].id);
 assert.equal((await f.request('notes/folders/import',{id:item.id})).status,404);
});
test('folder registrations and imported source metadata survive a full workspace restart',async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.folder,'persistent.md'),'Persistent source text.');const {item}=await f.api('notes/folders/register',{path:f.folder,name:'Saved fixture'});await f.api('notes/folders/import',{id:item.id});const note=(await f.api('state')).notes[0];
 await f.reopen();assert.equal((await f.api('notes/folders')).items[0].id,item.id);const restored=(await f.api('state')).notes[0];assert.equal(restored.id,note.id);assert.deepEqual(restored.source,note.source);assert.equal((await f.api('notes/folders/import',{id:item.id})).unchanged,1);
});
test('damaged optional folder metadata leaves the workspace usable and reports a recoverable folder error',async t=>{
 const registry='{"version":1,"items": broken fixture metadata';const f=await fixture(t,{registry});
 const folders=await f.request('notes/folders');assert.equal(folders.status,503);assert.match(folders.data.error,/recovery|metadata|folder/i);
 assert.equal((await f.request('notes/folders/register',{path:f.folder})).status,503);
 const note=await f.api('notes',{title:'Workspace still usable',body:'An optional folder registry must not stop the app.'});assert.ok(note.item.id);
 assert.equal((await f.api('state')).notes[0].body,'An optional folder registry must not stop the app.');
 assert.equal(await fs.readFile(path.join(f.dataDir,'notes-folders.json'),'utf8'),registry,'Recovery must preserve the damaged file');
});
