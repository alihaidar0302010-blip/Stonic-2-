(() => {
  let stream=null,recognizer=null,frame=0,generation=0;
  function stop(){generation++;cancelAnimationFrame(frame);stream?.getTracks().forEach(track=>track.stop());stream=null;recognizer?.close();recognizer=null;}
  async function start(area){
    stop();const ticket=generation;
    area.innerHTML='<p>Camera frames are processed on this computer. Hold a gesture: thumbs up selects the next room character; victory opens Agent; open palm stops desktop control.</p><video class="gesture-video" autoplay muted playsinline></video><p class="gesture-status" role="status">Loading local recognition model…</p><button class="quiet gesture-stop">Stop camera</button>';
    const video=area.querySelector('video'),status=area.querySelector('.gesture-status');
    area.querySelector('.gesture-stop').onclick=()=>{stop();video.srcObject=null;status.textContent='Camera stopped.';};
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera capture is unavailable in this browser.');
      const {FilesetResolver,GestureRecognizer}=await import('/__demo/vendor/vision_bundle.mjs');
      const files=await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      const model=await GestureRecognizer.createFromOptions(files,{baseOptions:{modelAssetPath:'/mediapipe/gesture_recognizer.task',delegate:'CPU'},runningMode:'VIDEO',numHands:1,minHandDetectionConfidence:.65,minTrackingConfidence:.65});
      if(ticket!==generation){model.close();return;}recognizer=model;
      const camera=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480},audio:false});
      if(ticket!==generation){camera.getTracks().forEach(track=>track.stop());return;}stream=camera;video.srcObject=camera;await video.play();
      status.textContent='Ready. Show one hand to the camera.';
      let lastFrame=0,lastVideo=-1,candidate='',since=0,acted='',lastAction=0,selected=0;
      function tick(time){
        if(ticket!==generation||!area.isConnected||document.querySelector('[data-scene="gesture"]')?.classList.contains('active')===false){stop();return;}
        if(time-lastFrame>120&&video.readyState>=2&&video.currentTime!==lastVideo){
          lastFrame=time;lastVideo=video.currentTime;
          try{const result=recognizer.recognizeForVideo(video,time);const best=result.gestures[0]?.[0];const name=best&&best.score>.7?best.categoryName:'None';
            status.textContent=name==='None'?'No recognized gesture.':name.replaceAll('_',' ')+' · '+Math.round(best.score*100)+'%';
            if(name!==candidate){candidate=name;since=time;acted='';}
            if(name!=='None'&&time-since>700&&acted!==name&&time-lastAction>1800){
              acted=name;lastAction=time;
              if(name==='Thumb_Up'){selected=(selected+1)%4;const names=['Alice','Bob','Carol','Dave'];document.querySelectorAll('[data-agent]').forEach(button=>button.classList.toggle('active',button.dataset.agent===names[selected]));window.dispatchEvent(new CustomEvent('town-select',{detail:names[selected]}));window.workspace?.toast(names[selected]+' selected.');}
              if(name==='Victory')document.querySelector('[data-view="agent"]')?.click();
              if(name==='Open_Palm')window.workspace?.api('computer/stop',{method:'POST',body:{}}).then(()=>window.workspace.toast('Desktop stop requested.')).catch(error=>window.workspace.toast(error.message));
            }
          }catch(error){status.textContent='Recognition stopped: '+error.message;stop();return;}
        }
        frame=requestAnimationFrame(tick);
      }
      frame=requestAnimationFrame(tick);
    }catch(error){stop();status.textContent=error.message;throw error;}
  }
  window.addEventListener('pagehide',stop);window.workspaceGestures={start,stop};
})();
