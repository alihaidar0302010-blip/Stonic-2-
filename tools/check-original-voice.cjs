const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {createOriginalVoice}=require('../backend/original-voice.cjs');
const {createVoiceBrainBridge}=require('../backend/voice-brain-bridge.cjs');
(async()=>{
  const root=path.resolve(__dirname,'..'),dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-voice-runtime-check-'));
  const complete=async(messages,{onDelta,reasoningEffort}={})=>{assert.equal(reasoningEffort,'low');assert.ok(messages.some(m=>m.role==='user'));onDelta?.('Original engine ');onDelta?.('fixture response');return{content:'Original engine fixture response'};};
  const engine=createOriginalVoice({root,dataDir,getSettings:()=>({}),getWorkspace:()=>({settings:{name:'Stonic',systemPrompt:'Fixture personality'}}),provider:()=>({model:'fixture-stonic-model',authKind:'chatgpt',key:''}),complete,emit:()=>{}});
  const bridge=createVoiceBrainBridge({complete});
  try{
    const status=await engine.configure({geminiKey:'fixture-key-never-sent-to-google'});assert.equal(status.configured,true);assert.equal(status.config.brain.provider,'stonic');assert.equal(status.profile.engine,'tts');assert.equal(status.listener,'gemini');assert.equal(status.timing.completedPauseMs,650);assert.equal(status.timing.incompletePauseMs,1500);
    const health=await engine.check();assert.equal(health.configured,true);assert.equal(health.sessions.length,0);
    console.log('Original Python engine started and accepted Stonic model + expressive speech configuration; no audio session started.');
    const connection=await bridge.start();
    await new Promise((resolve,reject)=>{
      const child=spawn(path.join(root,'runtime/desktop/resources/hermes-runtime/python/python.exe'),['-I','-B',path.join(__dirname,'check-original-voice.py'),root],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONIOENCODING:'utf-8',STONIC_VOICE_BRAIN_URL:connection.url,STONIC_VOICE_BRAIN_TOKEN:connection.token,STONIC_VOICE_SETTINGS:path.join(dataDir,'original-voice-settings.toml')}});let log='';
      const timer=setTimeout(()=>{child.kill();reject(new Error('Voice adapter verification timed out.'));},45000);
      child.stdout.on('data',chunk=>{const text=chunk.toString();if(text.includes('Original Pipecat brain adapter received'))console.log('Original Pipecat brain adapter received the fixture stream.');});child.stderr.on('data',chunk=>log=(log+chunk).slice(-4000));child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(new Error(log));});
    });
  }finally{engine.stop();bridge.stop();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
