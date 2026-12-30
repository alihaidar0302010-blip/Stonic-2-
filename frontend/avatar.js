/* Recovered Stonic geometry/shaders with responsive morphs and visibility-aware rendering. */
addEventListener('latest-ready',async()=>{
  const canvas=document.querySelector('#particle-avatar');if(!canvas)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'),shapes={core:[1,0,0],male:[0,1,0],female:[0,0,1]};
  let shape=localStorage.getItem('stonic-avatar-shape')||'female';if(!shapes[shape])shape='female';
  let from=[...shapes[shape]],to=[...from],started=-2000,type=0,raf=0,last=0,visible=true,disposed=false,lost=false,ready=false,voice=0,dirty=true;
  let width=canvas.clientWidth,height=canvas.clientHeight,gl,program,locations=new Map(),resources=[];
  const moving=()=>!reduced.matches&&(typeof preferences==='undefined'||preferences.motion!==false);
  const canRender=()=>ready&&!disposed&&!lost&&!document.hidden&&visible&&width>0&&height>0;
  function request(){dirty=true;if(canRender()&&!raf)raf=requestAnimationFrame(draw);}
  function reconcile(){if(!canRender()){cancelAnimationFrame(raf);raf=0;return;}last=0;request();}
  window.stonicAvatar={setShape(value){
    if(!shapes[value]||value===shape)return;const at=performance.now(),p=Math.min(1,Math.max(0,(at-started)/1100)),ease=p*p*(3-2*p);
    from=from.map((n,i)=>n+(to[i]-n)*ease);to=[...shapes[value]];type=value==='core'?2:shape==='core'?0:1;shape=value;started=moving()?at:at-1100;
    if(!moving())from=[...to];localStorage.setItem('stonic-avatar-shape',value);canvas.setAttribute('aria-label',value+' particle avatar');request();
    dispatchEvent(new CustomEvent('stonic-avatar-shape',{detail:{shape:value}}));
  },getShape:()=>shape};
  canvas.setAttribute('aria-label',shape+' particle avatar');
  const resized=new ResizeObserver(entries=>{const box=entries[0].contentRect;width=box.width;height=box.height;reconcile();});resized.observe(canvas);
  const viewed=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;reconcile();});viewed.observe(canvas);
  addEventListener('visibilitychange',reconcile);addEventListener('stonic-motion-change',reconcile);addEventListener('stonic-voice',request);reduced.addEventListener('change',reconcile);
  canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();lost=true;canvas.dataset.renderState='paused';reconcile();});
  let data,vertex,fragment;
  function disposeGL(){if(!gl||lost)return;for(const [kind,item]of resources)gl[kind](item);resources=[];}
  function compile(){
    locations=new Map();resources=[];
    const shader=(kind,source)=>{const value=gl.createShader(kind);gl.shaderSource(value,source);gl.compileShader(value);if(!gl.getShaderParameter(value,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(value));resources.push(['deleteShader',value]);return value;};
    program=gl.createProgram();resources.push(['deleteProgram',program]);gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));gl.useProgram(program);
    for(const[name,array,size]of[['aCore',data.core,4],['aMale',data.male,4],['aFemale',data.female,4],['aRnd',data.rnd,4],['aEdge',new Float32Array(data.count*2),2]]){
      const location=gl.getAttribLocation(program,name);if(location<0)continue;const buffer=gl.createBuffer();resources.push(['deleteBuffer',buffer]);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,array,gl.STATIC_DRAW);gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,size,gl.FLOAT,false,0,0);
    }
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);gl.disable(gl.DEPTH_TEST);ready=true;canvas.dataset.loaded='true';canvas.dataset.renderState='ready';request();
  }
  function uniform(name,...values){if(!locations.has(name))locations.set(name,gl.getUniformLocation(program,name));const loc=locations.get(name);if(loc===null)return;if(values.length===1)gl.uniform1f(loc,values[0]);else if(values.length===2)gl.uniform2f(loc,...values);else gl.uniform3f(loc,...values);}
  function draw(time){
    raf=0;if(!canRender())return;const animated=moving(),active=window.stonicAudio?.phase&&window.stonicAudio.phase!=='idle',budget=active?1000/30:1000/24;
    if(!dirty&&time-last<budget){raf=requestAnimationFrame(draw);return;}last=time;dirty=false;
    const dpr=Math.min(devicePixelRatio||1,1.5);if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);gl.viewport(0,0,canvas.width,canvas.height);}
    const t=animated?time/1000:1.2,progress=animated?Math.min(1,Math.max(0,(time-started)/1100)):1;
    voice+=(Math.min(1,window.stonicAudio?.level||0)-voice)*.18;if(!animated)voice=0;
    uniform('uTime',t);uniform('uProg',progress);uniform('uType',type);uniform('uScan',2);uniform('uPoint',2.35*dpr);uniform('uFocus',7.5);uniform('uMotion',animated?1:0);uniform('uRot',.32+(animated?Math.sin(t*.15)*.035:0));uniform('uWake',1);uniform('uVoice',voice);uniform('uHalo',1);uniform('uLift',.0118+(window.stonicAudio?.speaking?.006:0));uniform('uBeat',t*.25);uniform('uSand',0);uniform('uCam',1.32,7.5);
    const projection=1/Math.tan(10*Math.PI/360);uniform('uProj',projection*height/width,projection);uniform('uFade',.58,1.03);uniform('uFromW',...from);uniform('uToW',...to);uniform('uDeep',.07,.3,1);uniform('uMid',.28,.7,1);uniform('uIce',.85,.93,1);uniform('uScanCol',.45,.75,1);uniform('uGain',1.5);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.POINTS,0,data.count);uniform('uHalo',1.85);uniform('uGain',.16);gl.drawArrays(gl.POINTS,0,data.count);
    if(progress===1)from=[...to];if(animated)raf=requestAnimationFrame(draw);
  }
  canvas.addEventListener('webglcontextrestored',()=>{if(disposed||!data)return;lost=false;try{compile();}catch(error){canvas.dataset.renderState='unavailable';console.error('Avatar restore:',error.message);}});
  addEventListener('pagehide',event=>{cancelAnimationFrame(raf);raf=0;if(event.persisted)return;disposed=true;resized.disconnect();viewed.disconnect();reduced.removeEventListener('change',reconcile);disposeGL();});
  addEventListener('pageshow',event=>{if(event.persisted)reconcile();});
  try{
    const geometry=new Promise((resolve,reject)=>{const worker=new Worker('/assets/particles.worker-BuS4w4Gk.js');const timer=setTimeout(()=>{worker.terminate();reject(new Error('Avatar generation timed out.'));},30000);worker.onmessage=event=>{clearTimeout(timer);worker.terminate();resolve(event.data);};worker.onerror=event=>{clearTimeout(timer);worker.terminate();reject(new Error(event.message));};worker.postMessage({count:46000});});
    [data,vertex,fragment]=await Promise.all([geometry,fetch('/__demo/avatar/vertex.glsl').then(r=>{if(!r.ok)throw new Error('Avatar shader unavailable');return r.text();}),fetch('/__demo/avatar/fragment.glsl').then(r=>{if(!r.ok)throw new Error('Avatar shader unavailable');return r.text();})]);
    if(disposed)return;gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:false});if(!gl)throw new Error('WebGL is unavailable.');compile();
  }catch(error){canvas.dataset.renderState='unavailable';canvas.setAttribute('aria-label','Avatar unavailable: '+error.message);console.error('Avatar:',error.message);}
});
