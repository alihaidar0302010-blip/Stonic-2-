/* Compatibility for isolated, original 3.1.19 screens. No original auth root is mounted. */
(() => {
 const token=document.querySelector('meta[name="workspace-token"]').content;
 const listeners=new Map(),keys=new Map(),unsupported=new Set();let zoom=1;let data,profileDraft={},originalConfig={},persona={},effort='medium',featureEventsController=null;
 const satelliteFrames=new Set(),computerEventsSeen=new Set();let satelliteConsoleMode=false;
 const workListeners=new Set();let work=[];
 async function api(route,body,method=body===undefined?'GET':'POST'){
  const response=await fetch('/api/'+route,{method,headers:{'x-workspace-token':token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await response.json();if(!response.ok){const error=new Error(value.error||'Request failed.');error.code=value.code;error.chatId=value.chatId;throw error;}return value;
 }
 const nativeHost=()=>window.stonicDesktop||(parent!==window?parent.stonicDesktop:null);
 const native=(action,input)=>nativeHost()?nativeHost().call(action,input):Promise.reject(new Error('Open the native Stonic 2 app for this action.'));
 function emitLocal(channel,value){for(const listener of listeners.get(channel)||[])try{listener(value);}catch{}try{window.dispatchEvent(new CustomEvent('stonic-compat:'+channel,{detail:value}));}catch{}}
 async function pumpFeatureEvents(){
  if(featureEventsController||typeof AbortController!=='function')return;const controller=new AbortController();featureEventsController=controller;let delay=500;
  while(!controller.signal.aborted){let reader=null;try{
   const response=await fetch('/api/features/events',{headers:{'x-workspace-token':token},signal:controller.signal});
   if(!response.ok||!response.body)throw new Error('Feature event stream unavailable.');
   reader=response.body.getReader();const decoder=new TextDecoder();let pending='';delay=500;
   while(!controller.signal.aborted){const{value,done}=await reader.read();if(done)break;pending+=decoder.decode(value,{stream:true});let index;
    while((index=pending.indexOf('\n\n'))>=0){const block=pending.slice(0,index);pending=pending.slice(index+2);const line=block.split(/\r?\n/).find(item=>item.startsWith('data:'));if(!line)continue;let event;try{event=JSON.parse(line.slice(5).trim());}catch{continue;}
     if(event.type==='memory.changed')emitLocal('memory:event',event.data||{});
     if(event.type==='wake.detected')emitLocal('wake-word-detected',event.data||{});
     if(event.type==='agent.changed')emitLocal('agent:state',event.data||{});
     if(event.type==='desktop.notification'){const value=event.data||{};void native('notify',{title:String(value.title||'Stonic 2'),body:String(value.body||'')}).catch(()=>{});}
    }
   }
  }catch(error){if(controller.signal.aborted)break;await new Promise(resolve=>setTimeout(resolve,delay));delay=Math.min(8000,delay*2);}finally{if(reader){await reader.cancel().catch(()=>{});try{reader.releaseLock();}catch{}}}
  }
  if(featureEventsController===controller)featureEventsController=null;
 }
 window.addEventListener?.('pagehide',()=>featureEventsController?.abort(),{once:true});
 document.addEventListener?.('click',event=>{
  const button=event.target instanceof Element?event.target.closest('button'):null;if(!button)return;
  const expanded=button.getAttribute('title')==='Expand to full screen';
  const exited=satelliteConsoleMode&&button.textContent.trim()==='Exit';
  if(!expanded&&!exited)return;
  satelliteConsoleMode=expanded;
  const frame=[...satelliteFrames].filter(candidate=>candidate.isConnected).at(-1);
  if(frame)setTimeout(()=>{if(!frame.isConnected)return;void frame.setGodsEyeMode?.(satelliteConsoleMode).then(()=>{
   const address=[...document.querySelectorAll('input')].find(input=>input.placeholder==='Enter URL and press Enter…');
   const setter=address&&Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
   if(setter){setter.call(address,frame.src);address.dispatchEvent(new Event('input',{bubbles:true}));}
  });},80);
 },true);
 const nativeSubscriptions=new Map();
 function close(){if(parent!==window)parent.postMessage({type:'stonic-original-close'},location.origin);else location.href='/';}
 function screen(name,tab){if(parent!==window)parent.postMessage({type:'stonic-original-screen',screen:name,tab},location.origin);else location.href='/__original/screen?screen='+encodeURIComponent(name)+'&tab='+encodeURIComponent(tab||'engine');}
 function advanced(section){if(parent!==window)parent.postMessage({type:'stonic-original-advanced',section},location.origin);else location.href='/#settings='+encodeURIComponent(section);}
 async function refresh(){data=await api('features/status');data.computer=await api('computer/provider');originalConfig=data.settings.originalAgentConfig||originalConfig;bridge.data=data;return data;}
 function mergeAgentConfig(target,patch){const merged={...target};for(const [key,value]of Object.entries(patch)){if(['__proto__','prototype','constructor'].includes(key))continue;const previous=merged[key];merged[key]=value&&typeof value==='object'&&!Array.isArray(value)&&previous&&typeof previous==='object'&&!Array.isArray(previous)?mergeAgentConfig(previous,value):value;}return merged;}
 async function savePreferences(){
  if(Object.keys(profileDraft).length){await api('features/profile',profileDraft,'PATCH');profileDraft={};}
  const current=window.__originalState?.();if(current){await api('features/settings',{clapEnabled:current.clap===true,awareness:current.awareness.enabled===true,cameraPreviewEnabled:current.awareness.camera===true,cameraDeviceId:current.camera?.id||''},'PATCH');try{await native('settings',{awareness:current.awareness.enabled===true});}catch{}
   if(current.clap!==data.settings.clapEnabled){const wasRunning=data.wake.running;if(wasRunning)await api('features/wake/stop',{});if(current.clap||wasRunning)await api('features/wake/start',{confirmed:true});}
  }await refresh();return true;
 }
 async function executor(route,options={}){
  const method=options.method||'GET',body=options.body||{};try{
   if(route==='/api/model/info')return{ok:true,data:data.smart?.gemini?.configured?{provider:'gemini',model:data.smart.chatModel||'gemini-3.8-flash'}:null};
   if(route==='/api/env'&&method==='GET')return{ok:true,data:{GEMINI_API_KEY:{is_set:data.smart.gemini.configured},OPENROUTER_API_KEY:{is_set:false}}};
   if(route==='/api/providers/oauth')return{ok:true,data:{providers:[]}};
   if(route==='/api/config'){if(method!=='GET'){const selected=body.config?.agent?.reasoning_effort;if(!['low','medium','high','xhigh'].includes(selected))throw new Error('Choose a supported reasoning level.');await api('features/settings',{taskReasoningEffort:selected},'PATCH');effort=selected;data.settings.taskReasoningEffort=selected;}return{ok:true,data:{agent:{reasoning_effort:data.settings.taskReasoningEffort||effort}}};}
   if(route==='/api/model/set'){await api('settings',{model:body.model},'POST');return{ok:true,data:{provider:'gemini',model:body.model}};}
   if(route==='/api/env'&&method==='PUT'){if(body.key==='GEMINI_API_KEY')return{ok:true,data:{}};throw new Error('Configure extra providers in Advanced controls.');}
   return{ok:false,status:501,data:{error:'This original service is not connected to Stonic 2: '+route}};
  }catch(error){return{ok:false,status:409,data:{error:error.message}};}
 }
 async function invoke(command,...args){
  if(command.startsWith('presence:')&&nativeHost()?.presence?.invoke)return nativeHost().presence.invoke(command,...args);
  if(command==='voice-beta:start'){const host=parent!==window?parent:window;if(!host.stonicLiveVoice?.start)throw new Error('The Stonic live voice controls are not ready.');await host.stonicLiveVoice.start();return{ok:true,live:host.stonicLiveVoice.status()};}
  if(command==='voice-beta:leave'||command==='voice-beta:hangup'){const host=parent!==window?parent:window;if(host.stonicLiveVoice?.status().active)await host.stonicLiveVoice.stop();return{ok:true,live:host.stonicLiveVoice?.status()||{active:false,phase:'idle'}};}
  if(command==='web-search'||command==='voice-beta:web-search')return api('features/smart/research',{query:String(args[0]?.query||args[0]?.searchQuery||'').slice(0,1200)});
  if(command.startsWith('voice-beta:'))return api('features/voice/original/ui',{command,input:args[0]||{}});
  if(command==='awareness:configure')return window.__originalAwareness.configure(args[0]||{});
  if(command==='awareness:snapshot')return window.__originalAwareness.snapshot();
  if(command==='awareness:screenshot')return native('awareness/screenshot');
  if(command==='awareness:log')return api('features/awareness/log',args[0]||{});
  if(command.startsWith('memory:')){const value=await api('features/memory/original',{command:command.slice(7),input:args[0]||{}});if(command==='memory:export'&&value.ok){const url=URL.createObjectURL(new Blob([JSON.stringify(value.data,null,2)],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='Stonic-2-memory.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return{ok:true};}return value;}
  if(command.startsWith('skills-')){const state=await api('state'),input=args[0]||{};const skills=state.skills.filter(skill=>!skill.deletedAt),selected=skills.find(skill=>skill.id===input.folderName||skill.name===input.skillName);
   if(command==='skills-get-all')return{skills:skills.map(skill=>({...skill,folderName:skill.id,description:skill.description||'',author:skill.author||'Local',version:skill.version||'1.0.0',tags:skill.tags||[]}))};
   if(command==='skills-load-content')return{content:selected?.content||''};
   if(command==='skills-save'){if(input.folderName&&!selected)throw Error('Skill not found.');await api('skills'+(selected?'/'+encodeURIComponent(selected.id):''),{...input},selected?'PUT':'POST');return{success:true};}
   if(command==='skills-toggle'&&selected){await api('skills/'+encodeURIComponent(selected.id),{enabled:input.enabled===true},'PUT');return{success:true};}
   if(command==='skills-delete'&&selected){await api('skills/'+encodeURIComponent(selected.id),undefined,'DELETE');return{success:true};}
  }
  if(command==='computer:status')return api('computer/status');
  if(command==='computer:configure'){
   const input=args[0]||{};
   if(input.mode==='byok'){const status=await api('computer/provider');return{...status,ok:status.configured===true&&!!status.plannerModel&&!!status.groundingModel,provider:'byok'};}
   const patch={};if(typeof input.apiKey==='string')patch.apiKey=input.apiKey;if(input.clearKey===true)patch.clearKey=true;
   if(typeof input.plannerModel==='string')patch.plannerModel=input.plannerModel;if(typeof input.groundingModel==='string')patch.groundingModel=input.groundingModel;
   const status=await api('computer/provider',patch);return{...status,ok:status.configured===true};
  }
  if(command==='computer:run'){
   const input=args[0]||{},task=String(input.task||input.prompt||'').trim();if(!task)throw new Error('Enter a desktop task.');
   const started=await api('computer/run',{task,confirmed:input.confirmed===true,maxSteps:input.maxSteps});
   return{...started,ok:true,taskId:started.task?.id||'',maxSteps:started.task?.maxSteps||input.maxSteps||20,agentReady:started.task?.status==='running'};
  }
  if(command==='computer:result'){
   const input=args[0]||{},status=await api('computer/status'),events=status.events||[],done=[...events].reverse().find(event=>event.id===input.taskId&&event.event==='task_done');
   for(const event of events){const signature=JSON.stringify(event);if(computerEventsSeen.has(signature))continue;computerEventsSeen.add(signature);emitLocal('computer:event',event);}
   while(computerEventsSeen.size>300)computerEventsSeen.delete(computerEventsSeen.values().next().value);
   return done?{ok:true,done:true,result:done}:{ok:true,done:false,task:status.task||null};
  }
  if(command==='computer:stop')return api('computer/stop',{});
  if(command==='agenttown:get-preload-path')return null;
  if(command.startsWith('agenttown:')){const operation={'get-state':'status',start:'start',restart:'restart',stop:'stop'}[command.slice(10)];if(!operation)throw Error('Unknown Agent Town command.');const value=await api('features/town/'+operation,operation==='status'?undefined:{});for(const listener of listeners.get('agenttown:state')||[])listener(value);return value;}
  if(command==='presence:get-state'||command==='presence:set-prefs'||command==='presence:go-desktop'){
   let status;try{status=await native('status');}catch{if(command!=='presence:get-state')throw Error('Open the native Stonic 2 app to use the floating companion.');}
   if(status&&command!=='presence:get-state'){const input=args[0]||{},patch={};if(command==='presence:go-desktop')await native('floating');else{if(typeof input.enabled==='boolean')patch.enabled=input.enabled;if(['s','m','l'].includes(input.size))patch.size=input.size;if(typeof input.wallpaper==='boolean')patch.wallpaper=input.wallpaper;if(Object.keys(patch).length)await native('presence/preferences',patch);}status=await native('status');}
   const current=status?.presence||{},prefs=current.prefs||{},wallpaper=current.wallpaper||{status:'unsupported',error:null},supported=current.supported||{overlay:!!status,wallpaper:false};const value={prefs:{enabled:prefs.enabled??status?.floating===true,size:prefs.size||status?.floatingSize||'m',wallpaper:prefs.wallpaper===true},supported,overlay:current.overlay??status?.floating===true,wallpaper};for(const listener of listeners.get('presence:state')||[])listener(value);return value;
  }
  if(command==='visual-hub-capture-page'){const result=await native('visual/capture-page',args[0]||{});return{success:!result.cancelled};}
  if(command==='visual-hub-capture'){
   const host=parent!==window?parent:window,frame=host.stonicOriginal?.workspaceFrame?.(),rect=frame?.getBoundingClientRect?.(),b=args[0]||{};
   const number=(value,fallback)=>typeof value==='number'&&Number.isFinite(value)?value:fallback;
   const ratio=(outer,inner)=>Number.isFinite(outer)&&outer>0&&Number.isFinite(inner)&&inner>0?outer/inner:1;
   const scaleX=ratio(rect?.width,frame?.clientWidth),scaleY=ratio(rect?.height,frame?.clientHeight);
   const result=await native('visual/export',{format:'png',title:'Stonic visual',bounds:{x:number(rect?.left,0)+number(b.x,0)*scaleX,y:number(rect?.top,0)+number(b.y,0)*scaleY,width:Math.max(1,number(b.width,800))*scaleX,height:Math.max(1,number(b.height,600))*scaleY}});return{success:!result.cancelled};
  }
  if(command==='get-app-version'){try{return(await native('status')).version||'Stonic 2';}catch{return'Stonic 2';}}
  if(command==='minimize-window')return native('minimize');
  if(command==='download-update')return native('update/download');
  if(command==='stonic-remote:ensure')return data.remote||{running:false,devices:[]};
  if(command==='get-info-panel-data'||command==='get-detailed-system-info'){
   const [workspace,features,computer]=await Promise.all([api('state'),api('features/status'),api('computer/status')]);
   let nativeStatus=null;try{nativeStatus=await native('status');}catch{}
   return{ok:true,app:{name:'Stonic 2',version:nativeStatus?.version||'Stonic 2'},system:{platform:navigator.platform||'Desktop',cpuCores:navigator.hardwareConcurrency||null,deviceMemoryGb:navigator.deviceMemory||null},workspace:{chats:workspace.chats?.filter(item=>!item.deletedAt).length||0,notes:workspace.notes?.filter(item=>!item.deletedAt).length||0,activeTasks:(features.runs||[]).filter(item=>['queued','running','awaiting_approval'].includes(item.status)).length},memory:features.memory,voice:features.originalVoice,computer:{available:computer.available===true,running:computer.running===true,error:computer.error||''},lock:features.lock,awareness:features.awareness||nativeStatus?.awarenessStatus||null};
  }
  if(command==='fetch-dashboard-data')return api('news');
  if(command==='load-dashboard-settings')return(await api('state')).preferences||{};
  if(command==='save-dashboard-settings'){
   const patch=args[0]&&typeof args[0]==='object'&&!Array.isArray(args[0])?args[0]:{};const current=(await api('state')).preferences||{};
   return api('preferences',{...current,...patch},'PATCH');
  }
  if(command==='load-chats'||command==='load-history')return((await api('state')).chats||[]).map(chat=>({...chat,messages:(chat.messages||[]).map(message=>({...message,text:message.content||message.text||''}))}));
  if(command==='save-chats'||command==='save-history'){const value=args[0];return api('legacy/chats',Array.isArray(value)?{items:value}:value,'PUT');}
  if(command==='load-imported-folders')return(await api('notes/folders')).items;
  if(command==='save-imported-folders')return(await api('notes/folders',{items:Array.isArray(args[0])?args[0]:args[0]?.items||[]},'PUT')).items;
  if(command==='get-notes-path')return(await api('notes/folders')).notesPath;
  if(command==='pick-folder'){const selected=await native('choose-folder');return selected.path?(await api('notes/folders/register',{path:selected.path})).item:null;}
  if(command==='system-open')return native('notes/open-folder',{path:String(args[0]?.target??args[0]?.path??args[0]??'')});
  if(command==='load-notes')return((await api('state')).notes||[]).map(note=>({...note,content:note.body||note.content||''}));
  if(command==='save-notes'){
   const items=Array.isArray(args[0])?args[0]:Array.isArray(args[0]?.items)?args[0].items:[];
   const saved=[];for(const item of items.slice(0,2000)){if(!item||typeof item!=='object')continue;const id=String(item.id||'').trim(),body=String(item.body??item.content??'').slice(0,100000),input={...item,body,title:String(item.title||body.slice(0,80)||'Untitled note')};saved.push(await api('notes'+(id?'/'+encodeURIComponent(id):''),input,id?'PUT':'POST'));}
   return{ok:true,saved:saved.length};
  }
  if(command==='load-tasks')return(await api('state')).checklist||[];
  if(command==='save-tasks'){const items=Array.isArray(args[0])?args[0]:Array.isArray(args[0]?.items)?args[0].items:[];return api('checklist',{items},'PUT');}
  if(command==='load-memories'){const value=await api('features/memory/original',{command:'list',input:{limit:200}});return Array.isArray(value?.items)?value.items.map(item=>({...item,text:item.text_original||item.text||''})):[];}
  if(command==='save-memories')return api('features/memory/original',{command:'bulk-save',input:{items:Array.isArray(args[0])?args[0]:Array.isArray(args[0]?.items)?args[0].items:[]}});
  if(command.startsWith('facelock:')){
   const action=command.slice('facelock:'.length),routes={status:['lock/status','GET'],'verify-pin':['lock/pin','POST'],'verify-face':['lock/face','POST'],enroll:['lock/enroll','POST'],disable:['lock/disable','POST'],'change-pin':['lock/change-pin','POST'],'lock-now':['lock/now','POST']},selected=routes[action];
   if(!selected)throw new Error('Unknown Face Lock action.');return api('features/'+selected[0],args[0]||{},selected[1]);
  }
  if(command==='load-user-profile')return{...data.profile};
  if(command==='save-user-profile'){profileDraft={...profileDraft,...args[0]};await savePreferences();return true;}
  if(command==='auth-get-stored'||command==='auth-get-profile'||command==='stonic-cloud-token')return null;
  if(command==='get-gemini-token')return keys.get('gemini')||'';
  if(command==='get-gemini-token-backup')return keys.get('gemini-backup')||'';
  if(command==='get-openrouter-token')return keys.get('openrouter')||'';
  if(command==='save-gemini-token'){const key=String(args[0]||'').trim();await api('features/smart/configure',key?{enabled:true,apiKey:key,chatModel:data.smart.chatModel}:{clearKey:true,enabled:data.smart.enabled===true});if(key)keys.set('gemini',key);else keys.delete('gemini');await refresh();return true;}
  if(command==='save-openrouter-token'){const key=String(args[0]||'').trim();await api('computer/provider',key?{apiKey:key}:{clearKey:true});if(key)keys.set('openrouter',key);else keys.delete('openrouter');await refresh();return true;}
  if(command==='save-gemini-token-backup'){
   const key=String(args[0]||'').trim(),result=await api('features/voice/original/ui',{command:'voice-beta:save-config',input:{keys:{geminiBackup:key}}});
   if(result.ok!==true)throw new Error(result.message||'The backup Gemini key could not be saved.');
   if(key)keys.set('gemini-backup',key);else keys.delete('gemini-backup');await refresh();return true;
  }
  if(command==='get-sub-agent-config')return JSON.parse(JSON.stringify(originalConfig||{}));
  if(command==='save-sub-agent-config'){const update=args[0]&&typeof args[0]==='object'&&!Array.isArray(args[0])?args[0]:{};originalConfig=mergeAgentConfig(originalConfig,update);await api('features/settings',{originalAgentConfig:originalConfig},'PATCH');await savePreferences();return true;}
  if(command==='get-voice-assistant-mode')return data.settings.assistantDisplayMode||'standard';
  if(command==='save-voice-assistant-mode'){
   const value=args[0],mode=String(typeof value==='string'?value:value?.lane||value?.mode||'standard');
   if(!['standard','new','classic','beta'].includes(mode))throw new Error('Choose New or Classic assistant mode.');
   await api('features/settings',{assistantDisplayMode:mode},'PATCH');await refresh();return mode;
  }
  if(command==='get-voice-provider'){const config=await api('features/voice/original/ui',{command:'voice-beta:get-config'});return config.provider||'stonic';}
  if(command==='save-voice-provider'){
   const value=args[0],provider=String(typeof value==='string'?value:value?.provider||value?.engine||'');
   if(!['stonic','anthropic','gemini','groq','openrouter'].includes(provider))throw new Error('Choose a supported original voice brain provider.');
   const current=await api('features/voice/original/ui',{command:'voice-beta:get-config'}),tuning=current.tuning||{};
   const input={provider,voice:current.voice,thinking:current.thinking,models:current.models,responsePauseMs:tuning.responsePauseMs,earsModel:tuning.earsModel,speechModel:tuning.speechModel,liveModel:tuning.liveModel,femaleVoice:tuning.femaleVoice,maleVoice:tuning.maleVoice};
   return api('features/voice/original/ui',{command:'voice-beta:save-config',input});
  }
  if(command==='get-wake-word-enabled')return data.settings.wakeWordEnabled===true;
  if(command==='set-wake-word-enabled'){await api('features/settings',{wakeWordEnabled:args[0]===true},'PATCH');if(data.wake.running)await api('features/wake/stop',{});if(args[0]||data.settings.clapEnabled)await api('features/wake/start',{confirmed:true});await refresh();return true;}
  if(command==='get-auto-update-enabled')return data.settings.automaticUpdates===true;
  if(command==='set-auto-update-enabled'||command==='save-auto-update-enabled'){const enabled=(args[0]&&typeof args[0]==='object'?args[0].enabled:args[0])===true;await api('features/settings',{automaticUpdates:enabled},'PATCH');await refresh();return true;}
  if(command==='set-wake-word-name'){
   const value=String(typeof args[0]==='string'?args[0]:args[0]?.name||'').trim();if(!value||value.length>80||/[\x00-\x1f\x7f]/.test(value))throw new Error('Enter a wake phrase up to 80 characters.');
   const wasRunning=data.wake.running;if(wasRunning)await api('features/wake/stop',{});await api('features/settings',{wakeName:value},'PATCH');if(wasRunning)await api('features/wake/start',{confirmed:true});await refresh();return{ok:true,name:value};
  }
  if(command==='hermes:get-state'||command==='hermes:start'||command==='hermes:get-connection'){
   const smart=await api('features/smart/status'),hermes=smart.hermes||{};return{ok:hermes.available===true,state:hermes.available?'ready':'unavailable',...hermes};
  }
  if(command==='hermes:memory-read'){
   const result=await api('features/memory/original',{command:'list',input:{limit:100}}),items=Array.isArray(result?.items)?result.items:[];
   const render=values=>values.map(item=>String(item.text_original||item.text||'').trim()).filter(Boolean).join('\n');
   return{available:true,memory:render(items.filter(item=>!['identity','preference','relationship'].includes(item.type))),user:render(items.filter(item=>['identity','preference','relationship'].includes(item.type)))};
  }
  if(command==='hermes:memory-request')throw new Error('Use Stonic’s Memory screen to add, edit, or forget shared memories.');
  if(command==='hermes:share-fact')return api('features/memory/original',{command:'remember',input:{text:String(args[0]?.text||args[0]?.fact||'').slice(0,5000),source:'hermes'}});
  if(command==='hermes:whatsapp-pair-start')return api('features/integrations/whatsapp/start',{});
  if(command==='hermes:whatsapp-pair-cancel'||command==='hermes:whatsapp-unlink')return api('features/integrations/whatsapp/stop',{});
  if(command==='hermes:whatsapp-pair-info'){const integrations=await api('features/integrations/status');return integrations.whatsapp||{running:false,connected:false};}
  if(command==='hermes:whatsapp-set-phone')throw new Error('Set the recipient in Integrations → WhatsApp before sending.');
  if(command==='hermes:api')return executor(args[0],args[1]);
  if(command==='onboarding:machine-scan'){let nativeStatus=null;try{nativeStatus=await native('status');}catch{}return{ok:true,platform:navigator.platform,hardwareConcurrency:navigator.hardwareConcurrency||null,deviceMemoryGb:navigator.deviceMemory||null,appVersion:nativeStatus?.version||'Stonic 2',host:'This computer'};}
  if(command==='clipboard-read')return{success:true,text:await navigator.clipboard.readText()};
  if(command==='pick-and-read-files')return native('pick-and-read-files',{anyType:args[0]?.anyType===true});
  if(command==='clipboard-write'){await navigator.clipboard.writeText(String(args[0]?.text||''));return{success:true};}
  if(command==='open-external-link'){const url=new URL(args[0]);if(url.protocol!=='https:'||!['aistudio.google.com','elevenlabs.io','stonicai.com','www.youtube.com','youtube.com','mail.google.com','whatsapp.com','openrouter.ai'].includes(url.hostname)||url.username||url.password)throw new Error('Open this link manually.');try{await native('open-external',{url:url.href});}catch{window.open(url.href,'_blank','noopener');}return true;}
  if(command==='close-window'){close();return true;}
  if(command==='support-contact')return{success:false};
  unsupported.add(command);throw new Error('The original service is unavailable here: '+command);
 }
 const bridge={data:null,api,native,unsupported,setPersona(value){persona={name:String(value?.name||'').slice(0,120)};},editProfile(field,value){if(['name','location','profession'].includes(field))profileDraft[field]=String(value).slice(0,200);},
  close,advanced,screen,async applyCharacter(character){
   const custom=persona;persona={};
   const saved=await api('features/characters/configure',{id:character.id,name:String(custom.name||character.name||'Stonic').slice(0,120),gender:character.gender,prompt:character.prompt,awareness:character.awareness});
   await refresh();
   const host=parent!==window?parent:window,workspaceFrame=host.stonicOriginal?.workspaceFrame?.();
   await workspaceFrame?.contentWindow?.__stonicWorkspace?.refresh?.();
   await host.workspace?.refresh?.();
   host.stonicAvatar?.setShape(character.gender);
   if(host.stonicLiveVoice?.status().active)await host.stonicLiveVoice.stop();
   return saved;
  },tour(){close();if(parent!==window)parent.stonicRestoration?.tour();},
  async finishSetup(input){await api('features/onboarding',{name:input.name,age:input.age,answers:input.answers,characterId:input.characterId,characterName:persona.name,location:data.profile.location||'',profession:data.profile.profession||''});if(input.character)await bridge.applyCharacter(input.character);if(parent!==window)await parent.workspace.refresh();advanced('smart');},
  async validateKey(provider,enteredKey){
   if(!['gemini','openrouter'].includes(provider))return{state:'unknown',connected:false};
   const key=typeof enteredKey==='string'?enteredKey.trim():'';if(!key)return{state:'missing',connected:false};
   const issue=code=>{const value=String(code||'').toLowerCase(),kind=/401|invalid[_-]?(?:api[_-]?)?key|key[_-]?invalid|unauthori[sz]ed|unauthenticated|authentication[_-]?(?:error|failed)/.test(value)?'invalid_key':/key[_-]?missing|no[_-]?key|missing[_-]?(?:api[_-]?)?key/.test(value)?'no_key':/429|rate[_-]?limit/.test(value)?'rate_limit':/no[_-]?credits?|insufficient[_-]?(?:quota|credits|funds)/.test(value)?'no_credits':/key[_-]?limit/.test(value)?'key_limit':/quota|resource[_-]?exhausted/.test(value)?'quota':/403|forbidden|permission|locked/.test(value)?'forbidden':/model[_-]?(?:unavailable|not[_-]?found)|404/.test(value)?'model_unavailable':null;return kind?{state:'issue',connected:false,issue:{provider,kind}}:{state:'unknown',connected:false};};
   try{const checked=await api('features/voice/original/ui',{command:'voice-beta:check-provider',input:{provider,key}});return checked.ok===true?{state:'ok',connected:true}:issue(checked.code);}catch(error){return issue(error.code);}
  },removeVisual(id){void api('features/visuals/'+encodeURIComponent(id),undefined,'DELETE').catch(error=>parent.toast?.(error.message));},
  getWork:()=>work,subscribeWork(listener){workListeners.add(listener);return()=>workListeners.delete(listener);},setWork(runs,tasks=[]){const next=[...runs.map(run=>({...run,kind:'feature'})),...tasks.map(task=>({...task,kind:'legacy'}))].filter(run=>['queued','running','awaiting_approval'].includes(run.status)).map(run=>({id:run.id,kind:run.kind,name:run.owner==='stonic'?'Stonic':run.agent||'Task',task:run.status==='awaiting_approval'?'Waiting for your review':run.prompt,stopping:false}));if(JSON.stringify(next)!==JSON.stringify(work)){work=next;for(const listener of workListeners)listener();}},async stopWork(id){try{await Promise.all(work.filter(run=>!id||run.id===id).map(run=>run.kind==='feature'?api('features/agents/stop',{id:run.id}):api('cancel',{id:run.id})));return true;}catch{return false;}},invoke};
 window.__originalBridge=bridge;window.electronAPI={invoke,getZoomFactor:()=>zoom,setZoomFactor(value){zoom=Math.max(.5,Math.min(2,Number(value)||1));if(new URL(location.href).searchParams.get('screen')==='workspace'&&parent!==window){parent.postMessage({type:'stonic-original-zoom',value:zoom},location.origin);}else document.documentElement.style.zoom=String(zoom);},send(channel,...args){if(channel.startsWith('presence:'))nativeHost()?.presence?.send(channel,...args);},on(channel,callback){if(!listeners.has(channel))listeners.set(channel,new Set());listeners.get(channel).add(callback);const detach=channel.startsWith('presence:')?nativeHost()?.presence?.on(channel,callback):null;if(detach)nativeSubscriptions.set(callback,detach);return()=>{listeners.get(channel)?.delete(callback);nativeSubscriptions.get(callback)?.();nativeSubscriptions.delete(callback);};},removeListener(channel,callback){listeners.get(channel)?.delete(callback);nativeSubscriptions.get(callback)?.();nativeSubscriptions.delete(callback);},removeAllListeners(channel){for(const callback of listeners.get(channel)||[]){nativeSubscriptions.get(callback)?.();nativeSubscriptions.delete(callback);}listeners.delete(channel);}};
 bridge.audioAnalyser=(kind)=>{
  const state=()=>{const host=parent!==window?parent:window,audio=host.stonicAudio||{},speaking=audio.speaking===true,selected=kind||(speaking?'ai':'mic'),quiet=selected==='ai'&&!speaking||selected==='mic'&&(speaking||audio.listening===false);return{analyser:quiet?null:audio[selected==='ai'?'aiAnalyser':'micAnalyser'],level:quiet?0:audio.level||0};};
  return{fftSize:512,frequencyBinCount:256,getByteFrequencyData(buffer){const s=state();if(s.analyser?.getByteFrequencyData)s.analyser.getByteFrequencyData(buffer);else buffer.fill(Math.min(255,Math.round(s.level*255)));},getByteTimeDomainData(buffer){const s=state();if(s.analyser?.getByteTimeDomainData)s.analyser.getByteTimeDomainData(buffer);else buffer.fill(128);},getFloatTimeDomainData(buffer){const s=state();if(s.analyser?.getFloatTimeDomainData)s.analyser.getFloatTimeDomainData(buffer);else buffer.fill(s.level);}};
 };
 bridge.satelliteView=()=>{
  const frame=document.createElement('iframe');
  frame.title="God's Eye View — live global map";
   let fullConsole=false;satelliteFrames.add(frame);
  frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-downloads allow-popups');
  const src=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'src');
  let generation=0;
  const loadWorldView=async()=>{
   const ticket=++generation;let failure=null;
   for(let attempt=0;attempt<90;attempt++){
    if(ticket!==generation)return;
    try{
     const response=await fetch('/__world-view-url',{headers:{'x-workspace-token':token},cache:'no-store'});
     const result=await response.json().catch(()=>({}));
     if(response.ok&&result?.url){
      const url=new URL(result.url);
      if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!Number(url.port))throw new Error('The local World View address is invalid.');
      if(ticket!==generation)return;
       const base=url.href.replace(/\/?$/,'/');
       src.set.call(frame,fullConsole?base+'?embed=full':base+'?embed=1#lat=25&lon=75&alt=12000000&heading=0&pitch=-90&roll=0&style=normal&map=esri-imagery');
      return;
     }
     failure=new Error(result.error||'The local World View server is unavailable.');
     if(![502,503,504].includes(response.status))break;
    }catch(error){failure=error;}
    if(attempt<89)await new Promise(resolve=>setTimeout(resolve,500));
   }
   if(ticket===generation)src.set.call(frame,'/__demo/world-view-offline.html?reason='+encodeURIComponent(String(failure?.message||'Map service unavailable').slice(0,180)));
  };
  Object.defineProperty(frame,'src',{get:()=>src.get.call(frame),set:()=>{void loadWorldView();}});
  frame.reload=()=>{void loadWorldView();};
  frame.setGodsEyeMode=expanded=>{fullConsole=expanded===true;return loadWorldView();};
  frame.canGoBack=()=>false;frame.canGoForward=()=>false;frame.executeJavaScript=()=>Promise.resolve();
  frame.setZoomFactor=()=>{};frame.requestFullscreen=()=>frame.setGodsEyeMode(true);
  frame.addEventListener('load',()=>{frame.dispatchEvent(new Event('did-stop-loading'));frame.dispatchEvent(new Event('dom-ready'));});
  return frame;
 };
 bridge.reloadWorldViews=()=>Promise.all([...satelliteFrames].filter(frame=>frame.isConnected).map(frame=>frame.reload()));
 bridge.townView=()=>{
  const frame=document.createElement('iframe');frame.title='Original Agent Town';frame.setAttribute('sandbox','allow-scripts allow-same-origin');
  frame.reload=()=>{frame.src='/__town/';};
  frame.executeJavaScript=async source=>{
   const guest=frame.contentWindow?.__agentTownBridge;if(!guest?.ready)return null;
   if(source.includes("action:'ping'"))return guest.command({action:'ping'});
   // The original host wraps a JSON command in JavaScript. Extract only that
   // JSON object; never evaluate code sent through the compatibility bridge.
   const start=source.indexOf('.command(');if(start<0)throw Error('Unsupported town bridge request.');
   const json=source.slice(start+9).trimStart();if(json[0]!=='{')throw Error('Invalid town command.');
   let depth=0,quoted=false,escape=false,end=-1;
   for(let i=0;i<json.length;i++){const c=json[i];if(quoted){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')quoted=false;}else if(c==='"')quoted=true;else if(c==='{')depth++;else if(c==='}'&&!--depth){end=i+1;break;}}
   const input=JSON.parse(json.slice(0,end));if(!['ping','list_agents','assign_task','new_session','stop_task','session_history','get_result'].includes(input.action))throw Error('Unknown town command.');return guest.command(input);
  };
  frame.addEventListener('load',()=>{frame.dispatchEvent(new Event('did-stop-loading'));frame.dispatchEvent(new Event('dom-ready'));});return frame;
 };
 bridge.ready=refresh().then(async()=>{localStorage.setItem('stonic_awareness_enabled',String(data.settings.awareness===true));localStorage.setItem('stonic_awareness_camera',String(data.settings.cameraPreviewEnabled===true));void pumpFeatureEvents();if(new URL(location.href).searchParams.get('screen')==='workspace')bridge.workspaceState=await api('state');});
})();
