const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const {createVoiceBrainBridge}=require('./voice-brain-bridge.cjs');
const VOICE_PROVIDERS=['stonic','anthropic','gemini','groq','openrouter'];
const VOICE_MODELS={stonic:'',anthropic:'claude-haiku-5-5',gemini:'gemini-3.8-flash',groq:'openai/gpt-oss-120b',openrouter:'anthropic/claude-haiku-5.5'};
const validModel=value=>typeof value==='string'&&/^[a-zA-Z0-9_.:/@-]{1,120}$/.test(value);
function createOriginalVoice({root,dataDir,getSettings,getWorkspace,provider,complete,isLocked=()=>false,emit,onGeminiKey=()=>{},getSavedKeys=()=>({}),saveKeys=()=>{},fetchImpl=fetch,spawnImpl=spawn}){
  let child,port=0,token='',error='',configured=false,readyPromise,restorePromise,epoch=0,currentKeys={},publicConfig,configuredIdentity='';
  const speechRequests=new Set(),maxSpeechText=131072,maxSpeechBytes=32*1024*1024+44;
  const python=path.join(root,'runtime','desktop','resources','hermes-runtime','python','python.exe');
  const profileFile=path.join(dataDir,'original-voice-profile.json');
  const template=fs.readFileSync(path.join(root,'features','voice','settings.toml'),'utf8');
  const setting=(section,key)=>template.match(new RegExp('\\['+section+'\\][\\s\\S]*?\\n'+key+'\\s*=\\s*"([^"\\r\\n]+)"'))?.[1]||'';
  const defaults={responsePauseMs:'650',bargeInMode:'stop-words',brainProvider:'stonic',brainModel:'',engine:'tts',thinking:'low',stayQuiet:false,modeChosen:false,models:{...VOICE_MODELS},earsModel:setting('ears','model'),speechModel:setting('voice','model'),liveModel:setting('voice','live_model'),femaleVoice:setting('voice','female_voice'),maleVoice:setting('voice','male_voice')};
  let profile={...defaults,models:{...defaults.models}};
  try{const saved=JSON.parse(fs.readFileSync(profileFile,'utf8'));profile=normalize(saved,profile);}catch{}
  // The injected store decrypts under the current Windows account. Restoring
  // credentials never starts the voice process, microphone, or provider call.
  try{currentKeys=keyPatch(getSavedKeys()||{});}catch{error='Saved voice credentials could not be restored. Check secure storage in Settings.';}
  function normalize(input,base=profile){
    if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Voice settings must be an object.');
    if(input.mode!==undefined&&input.mode!=='custom')throw Object.assign(new Error('Stonic Cloud requires the original authenticated service. Use your own connections.'),{code:'cloud_unavailable'});
    const next={...base,models:{...base.models}};
    for(const key of Object.keys(defaults))if(typeof defaults[key]==='string'&&key in input){if(typeof input[key]!=='string'||input[key].length>120)throw new Error('Enter a valid '+key+'.');next[key]=input[key].trim();}
    for(const key of ['stayQuiet','modeChosen'])if(key in input){if(typeof input[key]!=='boolean')throw new Error('Enter a valid '+key+'.');next[key]=input[key];}
    if(!VOICE_PROVIDERS.includes(next.brainProvider))throw new Error('Choose the selected Stonic model or another supported brain provider.');
    if(!['low','medium','high'].includes(next.thinking))throw new Error('Choose Low, Medium, or High thinking.');
    if(next.stayQuiet)throw Object.assign(new Error('Stay quiet requires the original Claude desktop agent and is unavailable in this runtime.'),{code:'stay_quiet_unavailable'});
    const pauseMs=Number(next.responsePauseMs);if(!Number.isFinite(pauseMs)||pauseMs<450||pauseMs>1500)throw new Error('Choose a pause between 450 and 1500 milliseconds.');
    if(!['stop-words','speech','manual'].includes(next.bargeInMode))throw new Error('Choose Stop commands, Natural speech, or Manual interruption.');
    if(!['tts','live'].includes(next.engine))throw new Error('Choose Standard or Expressive speech.');
    for(const key of ['earsModel','speechModel','liveModel','femaleVoice','maleVoice'])if(!validModel(next[key]))throw new Error('Enter a valid '+key+'.');
    if(input.models!==undefined){if(!input.models||typeof input.models!=='object'||Array.isArray(input.models))throw new Error('Choose valid provider models.');for(const key of Object.keys(input.models)){if(!VOICE_PROVIDERS.includes(key)||!(validModel(input.models[key])||key==='stonic'&&input.models[key]===''))throw new Error('Choose a valid '+key+' model.');next.models[key]=input.models[key];}}
    if(next.brainModel&&!validModel(next.brainModel))throw new Error('Choose a valid brain model.');
    return next;
  }
  function persist(){fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(profileFile+'.tmp',JSON.stringify(profile,null,2),{mode:0o600});fs.renameSync(profileFile+'.tmp',profileFile);}
  function selectedProvider(){try{return provider();}catch{return null;}}
  function characterConfig(){const s=getSettings(),w=getWorkspace().settings,preset=require('./catalog/original-characters.json').find(p=>p.id===s.characterId),gender=s.characterGender==='male'||s.characterGender==='female'?s.characterGender:preset?.gender||'female',awareness=s.characterAwareness||preset?.awareness||'';return{id:s.characterId||'female_girlfriend',name:w.name,gender,prompt:w.systemPrompt,...(awareness?{awareness}:{})};}
  function configurationIdentity(){return JSON.stringify({character:characterConfig(),smart:getSettings().smartEnabled===true,model:selectedProvider()?.model});}
  function credentialsReady(){const chosen=getSettings().smartEnabled===true?'stonic':profile.brainProvider;return!!currentKeys.gemini&&(chosen==='stonic'?!!selectedProvider():chosen==='gemini'||!!currentKeys[chosen]);}
  function storeKeys(keys){try{saveKeys(Object.fromEntries(Object.entries(keys).filter(([,value])=>value)));}catch{throw Object.assign(new Error('Voice credentials could not be saved securely. Check Windows secure storage and try again.'),{code:'voice_secure_storage_failed'});}}
  function settings(){
    const existing=selectedProvider(),smart=getSettings().smartEnabled===true,chosen=smart?'stonic':profile.brainProvider,models={...profile.models,stonic:existing?.model||profile.models.stonic||'stonic'};
    if(profile.brainModel&&chosen===profile.brainProvider&&chosen!=='stonic')models[chosen]=profile.brainModel;
    const keys=Object.fromEntries(['gemini','geminiBackup','anthropic','groq','openrouter'].map(key=>[key,{set:!!currentKeys[key==='geminiBackup'?'gemini_backup':key],hint:'',source:currentKeys[key==='geminiBackup'?'gemini_backup':key]?'voice':null}]));
    keys.stonic={set:!!existing,hint:'',source:existing?'stonic':null};
    const missing=[];if(!keys.gemini.set)missing.push('gemini_key');if(chosen==='stonic'&&!existing)missing.push('stonic_connection');if(chosen!=='stonic'&&chosen!=='gemini'&&!keys[chosen].set)missing.push(chosen+'_key');
    return{ok:true,mode:'custom',modeChosen:profile.modeChosen,voice:profile.engine,provider:chosen,models,thinking:profile.thinking,stayQuiet:false,stayQuietAvailable:false,availableProviders:smart?['stonic']:[...VOICE_PROVIDERS],keys,cloud:{signedIn:false,active:false,available:false},ready:credentialsReady()&&missing.length===0,missing,tuning:{bargeInMode:profile.bargeInMode,responsePauseMs:profile.responsePauseMs,earsModel:profile.earsModel,speechModel:profile.speechModel,liveModel:profile.liveModel,femaleVoice:profile.femaleVoice,maleVoice:profile.maleVoice}};
  }
  const bridge=createVoiceBrainBridge({complete,isLocked});
  const status=()=>({running:!!child,available:fs.existsSync(python)&&fs.existsSync(path.join(root,'features','voice','server.py')),port:!!port,configured:configured||credentialsReady(),engineReady:configured,error,setupRequired:!credentialsReady(),profile:{...profile,models:{...profile.models}},config:publicConfig||null,engine:'original-stonic',speechProvider:'gemini',listener:'gemini',timing:{completedPauseMs:Number(profile.responsePauseMs),incompletePauseMs:Math.max(1500,Number(profile.responsePauseMs)*2),vadStartMs:250,vadStopMs:300,bargeInMode:profile.bargeInMode}});
  const sanitize=(value,secrets=[...Object.values(currentKeys),token])=>{let result=String(value||'');for(const key of secrets)if(key)result=result.split(key).join('[redacted]');return result.replace(/Bearer\s+\S+/gi,'Bearer [redacted]').slice(-1000);};
  function cancelSpeech(){for(const controller of speechRequests)controller.abort();speechRequests.clear();}
  function stop({preserveKeys=false}={}){epoch++;cancelSpeech();const previous=child;child=null;port=0;configured=false;publicConfig=null;if(!preserveKeys)currentKeys={};bridge.stop();previous?.kill();}
  async function start(){
    if(port)return;if(readyPromise)return readyPromise;
    const gen=epoch;error='';token=crypto.randomBytes(32).toString('hex');
    readyPromise=(async()=>{
      const connection=await bridge.start();if(gen!==epoch)throw new Error('Voice startup was stopped.');
      await new Promise((resolve,reject)=>{
        let settled=false,timer;const finish=err=>{if(settled)return;settled=true;clearTimeout(timer);err?reject(err):resolve();};
        const processChild=spawnImpl(python,['-I','-B',path.join(root,'backend','voice-bootstrap.py'),root],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1',STONIC_VOICE_TOKEN:token,STONIC_VOICE_BRAIN_URL:connection.url,STONIC_VOICE_BRAIN_TOKEN:connection.token,STONIC_VOICE_PARENT_PID:String(process.pid),STONIC_VOICE_PORT:'0',STONIC_VOICE_SETTINGS:path.join(dataDir,'original-voice-settings.toml'),STONIC_VOICE_LOG_LEVEL:'WARNING'}});
        child=processChild;timer=setTimeout(()=>{finish(new Error('The original voice engine took too long to start. '+error));if(child===processChild)stop({preserveKeys:true});},90000);let pending='';
        processChild.stdout.on('data',b=>{if(child!==processChild)return;pending+=b.toString();let idx;while((idx=pending.indexOf('\n'))>=0){const line=pending.slice(0,idx);pending=pending.slice(idx+1);try{const event=JSON.parse(line);if(event.event==='ready'&&Number.isInteger(event.port)&&event.port>0&&event.port<65536){port=event.port;finish();emit('voice.original-ready',status());}}catch{}}});
        processChild.stderr.on('data',b=>{if(child===processChild&&/ERROR|Traceback|Exception/i.test(b.toString()))error=sanitize(b.toString()).replace(/\x1b\[[0-9;]*m/g,'');});
        processChild.once('error',e=>{const message=sanitize(e.message);if(child===processChild){error=message;stop({preserveKeys:true});}finish(new Error(message));});
        processChild.once('exit',()=>{if(child===processChild){stop({preserveKeys:true});emit('voice.original-stopped',status());}finish(new Error('The original voice engine stopped. '+error));});
      });
    })();try{await readyPromise;}finally{readyPromise=null;}
  }
  async function call(route,input,method='POST'){
    if(!port)throw new Error('Connect the original Stonic voice engine in Voice setup first.');
    const r=await fetchImpl('http://127.0.0.1:'+port+route,{method,headers:{'x-stonic-voice-token':token,'Content-Type':'application/json'},...(input?{body:JSON.stringify(input)}:{}),signal:AbortSignal.timeout(60000),redirect:'error'});
    const value=await r.json();if(!r.ok)throw new Error(sanitize(value.message||value.error||'Voice engine returned HTTP '+r.status));return value;
  }
  async function speak(input={},options={}){
    if(isLocked())throw Object.assign(new Error('Unlock Stonic to use voice.'),{status:423,code:'stonic_locked'});
    if(!input||typeof input.text!=='string'||!input.text.trim())throw Object.assign(new Error('Speech text is required.'),{status:400,code:'invalid_speech_text'});
    if(input.text.length>maxSpeechText)throw Object.assign(new Error('Speech text must be 131,072 characters or fewer.'),{status:413,code:'speech_text_too_large'});
    options.signal?.throwIfAborted();
    await ensureConfigured();
    if(isLocked())throw Object.assign(new Error('Unlock Stonic to use voice.'),{status:423,code:'stonic_locked'});
    const character=characterConfig();
    const controller=new AbortController(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(310000),...(options.signal?[options.signal]:[])]),secrets=[...Object.values(currentKeys),token];
    speechRequests.add(controller);
    try{
      signal.throwIfAborted();
      const response=await fetchImpl('http://127.0.0.1:'+port+'/beta/speak',{method:'POST',headers:{'x-stonic-voice-token':token,'Content-Type':'application/json'},body:JSON.stringify({text:input.text,gender:character.gender}),signal,redirect:'error'});
      const contentType=response.headers.get('content-type')||'',isJson=/^application\/json(?:;|$)/i.test(contentType),limit=response.ok&&!isJson?maxSpeechBytes:65536,declared=Number(response.headers.get('content-length'));
      if(Number.isFinite(declared)&&declared>limit){await response.body?.cancel();throw Object.assign(new Error('The original speech response is too large.'),{status:502,code:'speech_audio_too_large'});}
      let size=0;const chunks=[];
      for await(const chunk of response.body||[]){signal.throwIfAborted();size+=chunk.length;if(size>limit)throw Object.assign(new Error('The original speech response is too large.'),{status:502,code:'speech_audio_too_large'});chunks.push(Buffer.from(chunk));}
      signal.throwIfAborted();const audio=Buffer.concat(chunks);
      if(!response.ok){let value;try{value=JSON.parse(audio.toString('utf8'));}catch{}const safeCode=sanitize(value?.code,secrets);throw Object.assign(new Error(sanitize(value?.message||value?.error||'Original speech returned HTTP '+response.status,secrets)),{status:response.status,code:/^[a-z][a-z0-9_]{0,79}$/.test(safeCode)?safeCode:'original_speech_failed'});}
      if(isLocked())throw Object.assign(new Error('Stonic was locked during speech.'),{status:423,code:'stonic_locked'});
      if(isJson){let value;try{value=JSON.parse(audio.toString('utf8'));}catch{}if(value?.deliveredLive===true)return{deliveredLive:true};}
      if(!/^audio\/(?:wav|x-wav)(?:;|$)/i.test(contentType)||audio.length<44||audio.toString('ascii',0,4)!=='RIFF'||audio.toString('ascii',8,12)!=='WAVE')throw Object.assign(new Error('The original voice engine returned invalid audio.'),{status:502,code:'invalid_speech_audio'});
      return{audio:audio.toString('base64'),mime:'audio/wav'};
    }catch(cause){
      if(signal.aborted)throw Object.assign(new Error('Original speech was stopped.'),{status:499,code:'original_speech_cancelled'});
      const safeCode=sanitize(cause.code,secrets);throw Object.assign(new Error(sanitize(cause.message||'Original speech failed.',secrets)),{status:cause.status||502,code:/^[a-z][a-z0-9_]{0,79}$/.test(safeCode)?safeCode:'original_speech_failed'});
    }finally{speechRequests.delete(controller);}
  }
  async function configure(input={}){
    if(isLocked())throw Object.assign(new Error('Unlock Stonic to change voice settings.'),{status:423,code:'stonic_locked'});
    const s=getSettings(),identity=configurationIdentity(),character=characterConfig();
    const next=normalize(input),pauseMs=Number(next.responsePauseMs);
    if(s.smartEnabled)next.brainProvider='stonic';
    const keys={...currentKeys,...keyPatch(input.keysPatch||{})};
    // Password fields are blank after loading; Apply keeps the saved key. The
    // original sheet's explicit keysPatch removal remains a separate action.
    if('geminiKey' in input){const patch=keyPatch({gemini:input.geminiKey});if(patch.gemini)Object.assign(keys,patch);}
    keys.gemini=keys.gemini||'';
    if(!keys.gemini)throw Object.assign(new Error('Add your Gemini speech key in Original Stonic voice setup. It powers the original listening and voices; no Realtime model is needed.'),{status:409,code:'original_voice_setup_required'});
    let existing;try{existing=provider();}catch(e){if(next.brainProvider==='stonic')throw e;}
    if(next.brainProvider==='stonic')next.brainModel=existing.model;
    else if(next.brainProvider!=='gemini'){
      const expected={openrouter:'openrouter.ai',groq:'api.groq.com',anthropic:'api.anthropic.com'}[next.brainProvider];
      if('brainKey' in input){const patch=keyPatch({[next.brainProvider]:input.brainKey});if(patch[next.brainProvider])Object.assign(keys,patch);}
      if(!keys[next.brainProvider]&&existing?.baseUrl){try{if(new URL(existing.baseUrl).hostname===expected)Object.assign(keys,keyPatch({[next.brainProvider]:existing.key||''}));}catch{}}
      if(!keys[next.brainProvider])throw new Error('Enter this brain provider’s key or choose Use selected Stonic model.');
      if(!next.brainModel)next.brainModel=next.models[next.brainProvider]||existing?.model||'';
    }
    if(next.brainProvider==='gemini'&&!next.brainModel)next.brainModel=next.models.gemini;
    if(!validModel(next.brainModel))throw new Error('Choose a connected model or enter this provider’s model ID.');
    next.models[next.brainProvider]=next.brainModel;
    let config=template;const replace=(section,key,value)=>{const re=new RegExp('(\\['+section+'\\][\\s\\S]*?\\n'+key+'\\s*=)[^\\n]*');config=config.replace(re,(_,prefix)=>prefix+' '+JSON.stringify(value));};
    replace('ears','model',next.earsModel);replace('voice','model',next.speechModel);replace('voice','live_model',next.liveModel);replace('voice','female_voice',next.femaleVoice);replace('voice','male_voice',next.maleVoice);
    replace('turn','interruption_mode',next.bargeInMode);replace('turn','vad_start_secs',0.25);replace('turn','vad_stop_secs',0.3);replace('turn','vad_confidence',0.8);replace('turn','smart_turn_max_wait_secs',Math.max(1.5,pauseMs/500));replace('turn','finished_wait_secs',pauseMs/1000);replace('turn','speech_timeout_secs',pauseMs/1000);
    config=config.replace(/(\[agent\][\s\S]*?\nenabled\s*=)\s*true/,'$1 false');fs.writeFileSync(path.join(dataDir,'original-voice-settings.toml'),config);
    if(Object.keys(input.keysPatch||{}).length||input.geminiKey?.trim()||input.brainKey?.trim())storeKeys(keys);
    currentKeys=keys;onGeminiKey(keys.gemini);await start();const gen=epoch;
    const result=await call('/beta/config',{mode:'custom',voice:next.engine,brain:{provider:next.brainProvider,model:next.brainModel,thinking:next.thinking},stay_quiet:false,keys,character,screen:{aim:'off'},agent:{tools:[]}});
    if(gen!==epoch)throw new Error('Voice setup was stopped.');configured=Array.isArray(result.missing)&&result.missing.length===0;
    if(!configured)throw new Error('The original voice engine needs: '+(result.missing||[]).join(', '));
    configuredIdentity=identity;
    profile=next;publicConfig={mode:'custom',brain:{provider:next.brainProvider,model:next.brainModel,thinking:next.thinking},voice:{engine:next.engine,model:next.engine==='live'?next.liveModel:next.speechModel,voice:character.gender==='male'?next.maleVoice:next.femaleVoice},ears:{model:next.earsModel},keys:Object.fromEntries(Object.entries(keys).map(([key,value])=>[key,!!value])),cloud:false,agent:{on:false,tools:0},screen:{on:false,aim:'off'},floor:false};error='';persist();emit('voice.original-configured',status());return status();
  }
  function keyPatch(input){
    if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Enter valid voice keys.');
    const result={};for(const [raw,value]of Object.entries(input)){const key=raw==='geminiBackup'?'gemini_backup':raw;if(!['gemini','gemini_backup','anthropic','groq','openrouter'].includes(key)){if(raw==='stonic'&&value==='')continue;throw new Error('Choose a supported key provider.');}if(typeof value!=='string'||value.length>400||/[\r\n\x00-\x1f\x7f]/.test(value))throw new Error('Enter a valid '+raw+' key.');result[key]=value.trim();}return result;
  }
  async function saveSettings(input={}){
    if(isLocked())throw Object.assign(new Error('Unlock Stonic to change voice settings.'),{status:423,code:'stonic_locked'});
    const patch=keyPatch(input.keys||{}),chosen=getSettings().smartEnabled===true?'stonic':input.provider||profile.brainProvider;
    const next=normalize({...input,brainProvider:chosen,engine:input.voice||profile.engine,...('mode'in input?{modeChosen:true}:{}),brainModel:input.models?.[chosen]||profile.models[chosen]||''});
    const keys={...currentKeys,...patch},existing=selectedProvider(),missing=!keys.gemini||chosen==='stonic'&&!existing||chosen!=='stonic'&&chosen!=='gemini'&&!keys[chosen];
    if(missing){if(Object.keys(patch).length)storeKeys(keys);stop();currentKeys=keys;profile=next;configured=false;if('gemini'in patch)onGeminiKey(keys.gemini||'');persist();emit('voice.original-settings',settings());return settings();}
    await configure({...next,keysPatch:patch});return settings();
  }
  async function checkProvider(input={}){
    if(isLocked())throw Object.assign(new Error('Unlock Stonic to check a voice provider.'),{status:423,code:'stonic_locked'});
    const chosen=input.provider;if(!VOICE_PROVIDERS.includes(chosen))throw new Error('Choose a supported voice provider.');
    if(chosen==='stonic'){const existing=selectedProvider();return existing?{ok:true,models:[{id:existing.model||'stonic',label:existing.model||'Selected Stonic AI model',note:'Selected in AI Engine'}]}:{ok:false,code:'stonic_key_missing',message:'Connect your AI provider in AI Engine.'};}
    const key=input.key===undefined?currentKeys[chosen]||'':keyPatch({[chosen]:input.key})[chosen];
    if(!key)return{ok:false,code:chosen+'_key_missing'};
    let response;try{await start();response=await call('/beta/models',{provider:chosen,key});}catch(cause){throw Object.assign(new Error(sanitize(cause.message,[key])),{code:'provider_failed'});}
    const safeCode=sanitize(response.code,[key]);
    const result={ok:response.ok===true,...(typeof response.code==='string'?{code:/^[a-z][a-z0-9_]{0,79}$/.test(safeCode)?safeCode:'provider_failed'}:{})};
    if(response.ok){result.models=(Array.isArray(response.models)?response.models:[]).filter(model=>validModel(model?.id)&&sanitize(model.id,[key])===model.id).slice(0,10000).map(model=>({id:model.id,label:sanitize(model.label||model.id,[key]).slice(0,200),note:sanitize(model.note||'',[key]).slice(0,200)}));if(chosen==='gemini'){result.ears=response.ears===true;result.voice=response.voice===true;}}
    else{result.code=result.code||'provider_failed';result.message=sanitize(response.message||'Provider check failed.',[key]);}
    return result;
  }
  async function hangup(){cancelSpeech();bridge.cancel();return port?call('/beta/hangup',{}):{ok:true};}
  function ensureConfigured(){
    if(configured&&port&&configuredIdentity===configurationIdentity())return Promise.resolve();
    if(!credentialsReady())throw Object.assign(new Error('Connect the original Stonic voice engine in Voice setup first.'),{status:409,code:'original_voice_setup_required',setupRequired:true});
    if(!restorePromise){const pending=configure();restorePromise=pending;pending.finally(()=>{if(restorePromise===pending)restorePromise=null;}).catch(()=>{});}
    return restorePromise;
  }
  return{peerHangup:id=>port?call('/api/peer/close',{pc_id:String(id)}):Promise.resolve({ok:true}),status,settings,saveSettings,checkProvider,configure,speak,stop,offer:input=>{const{chatId,...offer}=input;if(!configured&&!credentialsReady())throw Object.assign(new Error('Connect the original Stonic voice engine in Voice setup first.'),{status:409,code:'original_voice_setup_required'});bridge.setConversation({chatId:input.chatId});return ensureConfigured().then(()=>{if(isLocked())throw Object.assign(new Error('Unlock Stonic to use voice.'),{status:423,code:'stonic_locked'});return call('/api/offer',offer);});},candidates:input=>call('/api/offer',input,'PATCH'),hangup,interrupt:()=>{cancelSpeech();bridge.cancel();return port?call('/beta/interrupt',{}):Promise.resolve({ok:true});},check:()=>port?call('/beta/status',undefined,'GET'):status()};
}
module.exports={createOriginalVoice};
