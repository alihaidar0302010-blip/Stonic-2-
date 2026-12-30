'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../frontend/restoration.js'),'utf8');
function fixture({original=true,response}={}){
 const nodes=new Map(),calls={original:0,inlineClosed:0,settingsClosed:0,dialogs:0,api:[]};
 function element(){return{classList:{remove(){},add(){}},setAttribute(){},addEventListener(){},close(){},remove(){},showModal(){},set innerHTML(value){this.html=value;},get innerHTML(){return this.html;}};}
 nodes.set('#workspace-dialog',{close(){calls.settingsClosed++;}});
 const scope={console,Map,Date,URLSearchParams,document:{querySelector(selector){if(!nodes.has(selector))nodes.set(selector,element());return nodes.get(selector);},addEventListener(){},createElement(tag){if(tag==='dialog')calls.dialogs++;return element();},body:{append(){}}},navigator:{},localStorage:{getItem:()=>null},addEventListener(){},workspace:{api:async route=>{calls.api.push(route);return response?response(route):{characters:[{id:'female_assistant',gender:'female'}],characterId:'female_assistant'};}},stonicFeatures:{closeInline(){calls.inlineClosed++;}},Audio:class{},};
 scope.window=scope;scope.stonicOriginal=original?{workspaceFrame:()=>({contentWindow:{__stonicWorkspace:{tour(){calls.original++;}}}})}:undefined;
 vm.runInNewContext(source,scope);return{api:scope.stonicRestoration,calls,nodes};
}
test('Setup and tutorials launches the mounted original tour instead of a separate legacy tour dialog',async()=>{
 const f=fixture();f.api.guide({set innerHTML(value){this.html=value;}});await f.nodes.get('#guide-tour').onclick();assert.equal(f.calls.original,1);assert.equal(f.calls.inlineClosed,1);assert.equal(f.calls.settingsClosed,1);assert.equal(f.calls.dialogs,0);assert.deepEqual(f.calls.api,[]);
});
test('browser-only fallback retains the local narrated tour when the preserved workspace is unavailable',async()=>{
 const f=fixture({original:false}),result=await f.api.launchTour();assert.equal(result.original,false);assert.equal(f.calls.original,0);assert.equal(f.calls.dialogs,1);assert.deepEqual(f.calls.api,['features/onboarding']);assert.equal(f.calls.settingsClosed,1);
});
test('library search and sorting keep visual identity when another item appears between fetches',async()=>{
 const f=fixture({response:()=>({items:[{id:'inserted',title:'Newly inserted',updatedAt:'2026-11-16T10:00:00Z'},{id:'saved',title:'Saved diagram',updatedAt:'2026-11-15T10:00:00Z'},{id:'trashed',title:'Trashed diagram',updatedAt:'2026-11-14T10:00:00Z',deletedAt:'2026-11-16'}]})});
 const card=(id,trash=false)=>({dataset:{},querySelector(selector){return selector===(trash?'[data-visual-restore]':'[data-visual-open]')?{dataset:trash?{visualRestore:id}:{visualOpen:id}}:null;}}),saved=card('saved'),trashed=card('trashed',true),ordered=[];
 f.nodes.set('#visual-items',{append(item){ordered.push(item);}});await f.api.decorate('visuals',{isConnected:true,querySelectorAll:()=>[saved,trashed],prepend(){}});
 assert.equal(saved.dataset.visualTitle,'Saved diagram');assert.equal(trashed.dataset.visualTitle,'Trashed diagram');f.nodes.get('#restore-library-search').oninput({target:{value:'saved'}});assert.equal(saved.hidden,false);assert.equal(trashed.hidden,true);f.nodes.get('#restore-library-sort').onchange({target:{value:'recent'}});assert.equal(ordered[0],saved);
});
