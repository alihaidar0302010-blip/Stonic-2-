const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('native God’s Eye opens the Stonic workspace and never constructs another window',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../desktop/main.cjs'),'utf8'),start=source.indexOf('async function openWorldView(){'),end=source.indexOf('async function restartWorldView()',start);
 const events=[];let shown=0,oldClosed=0;
 const scope={worldViewStart:Promise.resolve(),worldViewUrl:'http://127.0.0.1:19001/',worldViewWindow:{isDestroyed:()=>false,close:()=>oldClosed++},show:()=>shown++,main:{webContents:{send:(channel,data)=>events.push({channel,data})}}};
 vm.runInNewContext(source.slice(start,end)+';globalThis.open=openWorldView;',scope);
 const result=await scope.open();assert.equal(result.embedded,true);assert.equal(shown,1);assert.equal(oldClosed,1);assert.equal(scope.worldViewWindow,null);
 assert.equal(events[0].data.type,'world-view/open');assert.equal(events[0].data.url,'http://127.0.0.1:19001/');
 scope.worldViewUrl='';await assert.rejects(scope.open(),/not ready/);assert.equal(events.length,1);
});
