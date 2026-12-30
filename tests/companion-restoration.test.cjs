const{test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
test('companion controls use bounded native actions; speaking returns to idle and task count updates',()=>{
 const nodes=new Map(),calls=[],shapes=[];let event;
 for(const id of ['open','hide','call','interrupt','stop','status','companion-name','companion-tasks'])nodes.set(id,{setAttribute(k,v){this[k]=v;}});
 const scope={window:null,document:{getElementById:id=>nodes.get(id)},stonicDesktop:{call:a=>calls.push(a),onEvent:fn=>event=fn},stonicAvatar:{setShape:s=>shapes.push(s)},dispatchEvent:()=>{},Event};scope.window=scope;
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/companion.js'),'utf8'),scope);
 for(const id of ['call','interrupt','stop','hide'])nodes.get(id).onclick();assert.deepEqual(calls,['voice/toggle','voice/interrupt','companion/stop','companion/hide']);
 event({type:'voice-state',phase:'speaking',active:true,level:.6,shape:'male',name:'Jarvis',tasks:2});assert.equal(nodes.get('call').textContent,'End voice');assert.equal(scope.stonicAudio.speaking,true);assert.equal(nodes.get('companion-tasks').textContent,'2 active tasks');
 event({type:'voice-state',phase:'idle',active:false,level:0,tasks:0});assert.equal(nodes.get('status').textContent,'Ready');assert.equal(nodes.get('call')['aria-pressed'],'false');assert.equal(nodes.get('companion-tasks').textContent,'');assert.deepEqual(shapes,['male']);
});
test('native preload permits companion controls but rejects unknown actions',async()=>{
 let api;const calls=[],electron={contextBridge:{exposeInMainWorld:(_name,value)=>api=value},ipcRenderer:{invoke:async(_channel,action)=>calls.push(action),on(){},removeListener(){}}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../desktop/preload.cjs'),'utf8'),{require:name=>{assert.equal(name,'electron');return electron;}});
 for(const action of ['companion/hide','companion/stop','companion/resize','voice/toggle','voice/interrupt','visual/capture-page'])await api.call(action);assert.equal(calls.length,6);await assert.rejects(api.call('run-any-command'),/Unknown/);
});
