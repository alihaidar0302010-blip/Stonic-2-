const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../frontend/avatar.js'),'utf8');

function eventTarget(){
  const listeners=new Map();
  return {
    addEventListener(type,listener){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(listener);},
    removeEventListener(type,listener){listeners.get(type)?.delete(listener);},
    emit(type,event={}){return [...(listeners.get(type)||[])].map(listener=>listener({...event,type}));}
  };
}

// Run the real initialization and scheduler, replacing only browser/device boundaries.
function avatarHarness({reduced=false,motion=true}={}){
  let now=0,nextFrame=0,nextResource=0;
  const events=eventTarget(),media={...eventTarget(),matches:reduced};
  const frames=new Map(),draws=[],uniforms=new Map(),stored=new Map(),workers=[],errors=[],deleted=[];
  const observations={resize:[],intersection:[]};
  let programs=0;
  const gl={
    createShader:()=>++nextResource,createBuffer:()=>++nextResource,createProgram:()=>{programs++;return ++nextResource;},
    getShaderParameter:()=>true,getProgramParameter:()=>true,getAttribLocation:()=>0,getUniformLocation:(_,name)=>name,
    uniform1f:(name,...values)=>uniforms.set(name,values),
    uniform2f:(name,...values)=>uniforms.set(name,values),
    uniform3f:(name,...values)=>uniforms.set(name,values),
    drawArrays:()=>draws.push(new Map(uniforms)),
    deleteShader:item=>deleted.push(item),deleteProgram:item=>deleted.push(item),deleteBuffer:item=>deleted.push(item)
  };
  for(const name of ['shaderSource','compileShader','attachShader','linkProgram','useProgram','bindBuffer','bufferData',
    'enableVertexAttribArray','vertexAttribPointer','enable','blendFunc','disable','viewport','clearColor','clear'])gl[name]=()=>{};
  for(const name of ['COMPILE_STATUS','LINK_STATUS','VERTEX_SHADER','FRAGMENT_SHADER','ARRAY_BUFFER','STATIC_DRAW',
    'FLOAT','BLEND','SRC_ALPHA','ONE','DEPTH_TEST','COLOR_BUFFER_BIT','POINTS'])gl[name]=name;
  const canvas={...eventTarget(),clientWidth:400,clientHeight:300,width:0,height:0,dataset:{},attributes:{},
    setAttribute(name,value){this.attributes[name]=value;},getContext:()=>gl};
  const document={hidden:false,querySelector:selector=>selector==='#particle-avatar'?canvas:null};
  const audio={phase:'idle',level:0};
  function observer(kind){return class{
    constructor(callback){this.callback=callback;this.disconnected=false;observations[kind].push(this);}
    observe(){} disconnect(){this.disconnected=true;}
  };}
  class Worker{
    constructor(url){this.url=url;workers.push(this);}
    postMessage(message){this.message=message;queueMicrotask(()=>this.onmessage({data:{count:2,
      core:new Float32Array(8),male:new Float32Array(8),female:new Float32Array(8),rnd:new Float32Array(8)}}));}
    terminate(){this.terminated=true;}
  }
  const sandbox={
    document,preferences:{motion},stonicAudio:audio,devicePixelRatio:2,performance:{now:()=>now},Worker,
    ResizeObserver:observer('resize'),IntersectionObserver:observer('intersection'),
    matchMedia:()=>media,localStorage:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value)},
    requestAnimationFrame:callback=>{const id=++nextFrame;frames.set(id,callback);return id;},
    cancelAnimationFrame:id=>frames.delete(id),
    addEventListener:events.addEventListener,dispatchEvent:event=>{events.emit(event.type,event);return true;},
    CustomEvent:class{constructor(type,options={}){this.type=type;this.detail=options.detail;}},
    fetch:async()=>({ok:true,text:async()=> 'void main() {}'}),
    setTimeout:()=>1,clearTimeout:()=>{},console:{error:(...args)=>errors.push(args)}
  };
  sandbox.window=sandbox;
  vm.runInNewContext(source,sandbox,{filename:'frontend/avatar.js'});
  return {
    canvas,document,media,audio,preferences:sandbox.preferences,stored,workers,draws,errors,deleted,observations,
    get avatar(){return sandbox.stonicAvatar;},get pending(){return frames.size;},get programs(){return programs;},
    get uniforms(){return draws.at(-1);},
    async start(){await Promise.all(events.emit('latest-ready'));assert.deepEqual(errors,[]);},
    now(value){now=value;},emit:(type,event)=>events.emit(type,event),
    resize(width,height){observations.resize[0].callback([{contentRect:{width,height}}]);},
    intersect(isIntersecting){observations.intersection[0].callback([{isIntersecting}]);},
    step(time){
      now=time;
      const queued=[...frames];
      for(const [id,callback]of queued){if(frames.delete(id))callback(time);}
      return draws.at(-1);
    }
  };
}

function scalar(frame,name){return frame.get(name)[0];}
function weights(frame,name){return frame.get(name);}

test('avatar waits for latest-ready, then sends distinct morph endpoints and advancing progress',async()=>{
  const h=avatarHarness();
  assert.equal(h.avatar,undefined);
  assert.equal(h.workers.length,0);
  assert.equal(h.pending,0);
  await h.start();
  assert.equal(h.canvas.dataset.loaded,'true');
  assert.equal(h.workers.length,1);
  assert.equal(h.workers[0].terminated,true);
  assert.equal(h.pending,1);
  h.step(1000);
  assert.deepEqual(weights(h.uniforms,'uFromW'),[0,0,1]);
  assert.deepEqual(weights(h.uniforms,'uToW'),[0,0,1]);

  h.now(1100);h.avatar.setShape('male');
  assert.equal(h.pending,1,'changing a shape must reuse the pending frame');
  let frame=h.step(1100);
  assert.deepEqual(weights(frame,'uFromW'),[0,0,1]);
  assert.deepEqual(weights(frame,'uToW'),[0,1,0]);
  assert.equal(scalar(frame,'uProg'),0);
  frame=h.step(1650);
  assert.deepEqual(weights(frame,'uFromW'),[0,0,1]);
  assert.deepEqual(weights(frame,'uToW'),[0,1,0]);
  assert.equal(scalar(frame,'uProg'),.5);
  frame=h.step(2200);
  assert.equal(scalar(frame,'uProg'),1);
  frame=h.step(2300);
  assert.deepEqual(weights(frame,'uFromW'),[0,1,0]);
  assert.deepEqual(weights(frame,'uToW'),[0,1,0]);
  assert.equal(h.avatar.getShape(),'male');
  assert.equal(h.stored.get('stonic-avatar-shape'),'male');
  assert.equal(h.canvas.attributes['aria-label'],'male particle avatar');
});

test('steady rendering observes the idle frame budget and raises it while audio is active',async()=>{
  const h=avatarHarness();await h.start();h.step(1000);
  const drawn=h.draws.length;
  h.step(1010);h.step(1040);
  assert.equal(h.draws.length,drawn,'early callbacks must not redraw the idle avatar');
  assert.equal(h.pending,1,'throttling retains only one scheduled callback');
  h.step(1042);
  assert.ok(h.draws.length>drawn,'idle drawing resumes after its frame budget');
  const idleDrawn=h.draws.length;
  h.audio.phase='speaking';h.step(1077);
  assert.ok(h.draws.length>idleDrawn,'active audio draws sooner than the idle budget');
  assert.equal(h.pending,1);
});

for(const preference of ['system','application']){
  test(`${preference} reduced motion snaps shapes and stops the frame loop, including live changes`,async()=>{
    const h=avatarHarness({reduced:preference==='system',motion:preference!=='application'});
    const setMotion=enabled=>{
      if(preference==='system'){h.media.matches=!enabled;h.media.emit('change');}
      else{h.preferences.motion=enabled;h.emit('stonic-motion-change');}
    };
    await h.start();
    let frame=h.step(1000);
    assert.equal(scalar(frame,'uMotion'),0);
    assert.equal(scalar(frame,'uProg'),1);
    assert.equal(h.pending,0,'a static avatar must not perpetually request frames');
    h.now(1100);h.avatar.setShape('male');
    assert.equal(h.pending,1,'a shape change still needs one static render');
    frame=h.step(1100);
    assert.deepEqual(weights(frame,'uFromW'),[0,1,0]);
    assert.deepEqual(weights(frame,'uToW'),[0,1,0]);
    assert.equal(scalar(frame,'uProg'),1);
    assert.equal(h.pending,0);

    setMotion(true);frame=h.step(1200);
    assert.equal(scalar(frame,'uMotion'),1);
    assert.equal(h.pending,1);
    h.now(1300);h.avatar.setShape('core');
    frame=h.step(1575);
    assert.ok(scalar(frame,'uProg')>0&&scalar(frame,'uProg')<1);
    setMotion(false);frame=h.step(1600);
    assert.equal(scalar(frame,'uMotion'),0);
    assert.equal(scalar(frame,'uProg'),1,'disabling motion finishes an in-flight transition');
    assert.equal(h.pending,0);
    setMotion(true);frame=h.step(1700);
    assert.deepEqual(weights(frame,'uFromW'),[1,0,0],'reenabling motion must not replay the old transition');
    assert.deepEqual(weights(frame,'uToW'),[1,0,0]);
    setMotion(false);h.step(1800);
    assert.equal(h.pending,0);
  });
}

for(const reason of ['hidden document','offscreen canvas','zero-size canvas']){
  test(`avatar pauses for ${reason} and resumes with the latest requested shape`,async()=>{
    const h=avatarHarness();await h.start();h.step(1000);
    const pause=()=>{
      if(reason==='hidden document'){h.document.hidden=true;h.emit('visibilitychange');}
      else if(reason==='offscreen canvas')h.intersect(false);
      else h.resize(0,0);
    };
    const resume=()=>{
      if(reason==='hidden document'){h.document.hidden=false;h.emit('visibilitychange');}
      else if(reason==='offscreen canvas')h.intersect(true);
      else h.resize(500,320);
    };
    pause();assert.equal(h.pending,0);
    const drawn=h.draws.length;
    h.now(1100);h.avatar.setShape('core');h.emit('stonic-voice');
    h.step(2400);
    assert.equal(h.pending,0,'events must not restart rendering while it cannot be seen');
    assert.equal(h.draws.length,drawn);
    resume();assert.equal(h.pending,1);
    const frame=h.step(2500);
    assert.ok(h.draws.length>drawn);
    assert.deepEqual(weights(frame,'uToW'),[1,0,0]);
    assert.equal(scalar(frame,'uProg'),1);
    assert.equal(h.pending,1);
    if(reason==='zero-size canvas'){
      assert.equal(h.canvas.width,750,'pixel ratio is capped when the surface returns');
      assert.equal(h.canvas.height,480);
    }
  });
}

test('WebGL context loss cancels rendering and restoration rebuilds one render loop',async()=>{
  const h=avatarHarness();await h.start();h.step(1000);
  assert.equal(h.programs,1);
  let prevented=false;
  h.canvas.emit('webglcontextlost',{preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(h.canvas.dataset.renderState,'paused');
  assert.equal(h.pending,0);
  const drawn=h.draws.length;
  h.emit('stonic-voice');h.step(1100);
  assert.equal(h.draws.length,drawn);
  h.canvas.emit('webglcontextrestored');
  assert.equal(h.programs,2);
  assert.equal(h.canvas.dataset.renderState,'ready');
  assert.equal(h.workers.length,1,'restoring the context reuses generated geometry');
  assert.equal(h.pending,1);
  h.emit('visibilitychange');h.intersect(true);
  assert.equal(h.pending,1);
  h.step(1200);
  assert.ok(h.draws.length>drawn);
  assert.equal(h.pending,1);
  assert.deepEqual(h.errors,[]);
});

test('page cache suspension resumes, while a final page exit disposes renderer resources',async()=>{
  const h=avatarHarness();await h.start();h.step(1000);
  h.emit('pagehide',{persisted:true});
  assert.equal(h.pending,0);
  assert.equal(h.deleted.length,0);
  h.emit('pageshow',{persisted:true});
  assert.equal(h.pending,1);
  h.step(1100);
  h.emit('pagehide',{persisted:false});
  assert.equal(h.pending,0);
  assert.ok(h.deleted.length>0);
  assert.equal(h.observations.resize[0].disconnected,true);
  assert.equal(h.observations.intersection[0].disconnected,true);
  h.emit('stonic-voice');h.emit('pageshow',{persisted:true});h.canvas.emit('webglcontextrestored');
  assert.equal(h.pending,0,'disposed pages must not resurrect the renderer');
  assert.equal(h.programs,1);
});
