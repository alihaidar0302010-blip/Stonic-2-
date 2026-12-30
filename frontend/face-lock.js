(() => {
  let landmarker,session,stream,stopped=false;
  const target=[[38.2946,51.6963],[73.5318,51.5014],[56.0252,71.7366],[41.5493,92.3655],[70.7299,92.2041]];
  function alignment(points){let sx=0,sy=0,tx=0,ty=0;for(let i=0;i<5;i++){sx+=points[i][0]/5;sy+=points[i][1]/5;tx+=target[i][0]/5;ty+=target[i][1]/5;}let dot=0,cross=0,den=0;for(let i=0;i<5;i++){const x=points[i][0]-sx,y=points[i][1]-sy,u=target[i][0]-tx,v=target[i][1]-ty;dot+=x*u+y*v;cross+=x*v-y*u;den+=x*x+y*y;}const a=dot/den,b=cross/den;return[a,b,-b,a,tx-a*sx+b*sy,ty-b*sx-a*sy];}
  async function models(){
    if(!landmarker){const {FilesetResolver,FaceLandmarker}=await import('/__demo/vendor/vision_bundle.mjs');const files=await FilesetResolver.forVisionTasks('/mediapipe/wasm');landmarker=await FaceLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:'/facelock/face_landmarker.task',delegate:'CPU'},runningMode:'VIDEO',numFaces:2,outputFaceBlendshapes:true});}
    if(!window.ort)window.ort=await import('/facelock/ort.wasm.bundle.min.js');
    const ort=window.ort;
    if(!session){ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths={wasm:new URL('/facelock/ort-wasm-simd-threaded.wasm',location.href).href};session=await ort.InferenceSession.create('/facelock/sface.onnx',{executionProviders:['wasm']});}
  }
  function stop(){stopped=true;stream?.getTracks().forEach(t=>t.stop());stream=null;}
  async function capture(area,count=4){stop();stopped=false;area.innerHTML='<video autoplay muted playsinline></video><p role="status">Loading the local face models…</p><button type="button">Cancel camera</button>';const video=area.querySelector('video'),status=area.querySelector('p');area.querySelector('button').onclick=stop;
    try{await models();if(stopped)throw new Error('Camera cancelled.');stream=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480},audio:false});video.srcObject=stream;await video.play();
      const crop=document.createElement('canvas');crop.width=crop.height=112;const ctx=crop.getContext('2d',{willReadFrequently:true});const samples=[];let blinkStage=0,lastSample=0,lastFrame=-1;const deadline=performance.now()+45000;
      while(!stopped&&area.isConnected&&performance.now()<deadline){await new Promise(resolve=>setTimeout(resolve,110));if(video.currentTime===lastFrame)continue;lastFrame=video.currentTime;const result=landmarker.detectForVideo(video,performance.now());if(result.faceLandmarks.length!==1){status.textContent='Keep one face in view.';continue;}const m=result.faceLandmarks[0],scores=result.faceBlendshapes[0]?.categories||[];const left=scores.find(c=>c.categoryName==='eyeBlinkLeft')?.score||0,right=scores.find(c=>c.categoryName==='eyeBlinkRight')?.score||0;
        if(blinkStage===0&&left<.25&&right<.25)blinkStage=1;else if(blinkStage===1&&left>.55&&right>.55)blinkStage=2;else if(blinkStage===2&&left<.25&&right<.25)blinkStage=3;
        if(blinkStage<3){status.textContent='Look toward the camera and blink once.';continue;}
        if(performance.now()-lastSample<350)continue;lastSample=performance.now();const point=i=>[m[i].x*video.videoWidth,m[i].y*video.videoHeight];const eyes=[point(468),point(473)].sort((a,b)=>a[0]-b[0]),mouth=[point(61),point(291)].sort((a,b)=>a[0]-b[0]);const points=[...eyes,point(1),...mouth];ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,112,112);ctx.setTransform(...alignment(points));ctx.drawImage(video,0,0);const image=ctx.getImageData(0,0,112,112).data,input=new Float32Array(112*112*3),pixels=112*112;for(let i=0;i<pixels;i++){input[i]=image[4*i];input[pixels+i]=image[4*i+1];input[2*pixels+i]=image[4*i+2];}const result2=await session.run({[session.inputNames[0]]:new window.ort.Tensor('float32',input,[1,3,112,112])});const values=Array.from(result2[session.outputNames[0]].data);if(values.length!==128)throw new Error('Unexpected face model output.');samples.push(values);status.textContent='Face sample '+samples.length+' of '+count+' captured.';if(samples.length>=count){stop();video.srcObject=null;return samples;}
      }throw new Error(stopped?'Camera cancelled.':'No verified face was captured. Try better lighting and blink clearly.');
    }finally{stop();video.srcObject=null;}
  }
  window.stonicFace={capture,stop,alignment,models};
  addEventListener('beforeunload',stop);
})();
