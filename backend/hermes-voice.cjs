const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const {spawn}=require('node:child_process');

const VOICES=Object.freeze({
  'en-US-AriaNeural':'English (US) · Aria',
  'en-US-JennyNeural':'English (US) · Jenny',
  'en-US-AndrewNeural':'English (US) · Andrew',
  'en-US-BrianNeural':'English (US) · Brian',
  'en-GB-SoniaNeural':'English (UK) · Sonia',
  'en-GB-RyanNeural':'English (UK) · Ryan',
  'ur-PK-UzmaNeural':'Urdu (Pakistan) · Uzma',
  'ur-PK-AsadNeural':'Urdu (Pakistan) · Asad',
});

function createHermesVoice({root,dataDir}){
  const runtime=path.join(root,'runtime','desktop','resources','hermes-runtime');
  const python=path.join(runtime,'python','python.exe');
  const source=path.join(runtime,'src');
  const packages=path.join(runtime,'venv','Lib','site-packages');
  const worker=path.join(root,'backend','hermes-voice-worker.py');
  const status=()=>({available:[python,source,packages,worker].every(fs.existsSync),provider:'Hermes built-in Edge TTS',requiresInternet:true,requiresApiKey:false,voices:Object.entries(VOICES).map(([id,label])=>({id,label}))});
  async function speak({text,voice='en-US-AriaNeural',signal}={}){
    const value=String(text||'').trim();
    if(!value)throw Object.assign(new Error('Speech text is required.'),{status:400});
    if(value.length>5000)throw Object.assign(new Error('Hermes voice supports up to 5,000 characters per request.'),{status:413});
    if(!Object.hasOwn(VOICES,voice))throw Object.assign(new Error('Choose one of the listed Hermes voices.'),{status:400});
    const current=status();if(!current.available)throw Object.assign(new Error('The bundled Hermes voice runtime is unavailable.'),{status:503});
    signal?.throwIfAborted();
    const folder=await fsp.mkdtemp(path.join(dataDir,'hermes-voice-'));
    if(signal?.aborted){await fsp.rm(folder,{recursive:true,force:true}).catch(()=>{});signal.throwIfAborted();}
    const audioPath=path.join(folder,'speech.mp3');
    const env={...process.env};
    for(const key of Object.keys(env))if(/API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^CODEX_HOME$|^HERMES_|^PYTHONHOME$|^VIRTUAL_ENV$/i.test(key))delete env[key];
    env.HERMES_HOME=path.join(dataDir,'hermes-agent');
    env.PYTHONPATH=[source,packages].join(path.delimiter);
    env.PYTHONIOENCODING='utf-8';env.PYTHONDONTWRITEBYTECODE='1';env.STONIC_HERMES_TTS_OUTPUT=audioPath;
    const child=spawn(python,['-B','-u',worker],{cwd:root,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
    let stdout='',stderr='',settled=false;
    const cancel=()=>{if(!child.killed)child.kill();};
    const timer=setTimeout(()=>{if(!child.killed)child.kill();},60000);
    signal?.addEventListener('abort',cancel,{once:true});
    try{
      const result=await new Promise((resolve,reject)=>{
        child.once('error',reject);
        child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
        child.stdin.on('error',()=>{});
        child.stdout.on('data',chunk=>{stdout=(stdout+chunk).slice(-16000);});
        child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-4000);});
        child.once('close',code=>{
          if(signal?.aborted)return reject(Object.assign(new Error('Hermes speech was stopped.'),{status:499,code:'speech_cancelled'}));
          if(code!==0)return reject(Object.assign(new Error('Hermes voice could not synthesize speech.'+(stderr.trim()?' '+stderr.trim().slice(-700):'')),{status:502}));
          try{const line=stdout.trim().split(/\r?\n/).at(-1),value=JSON.parse(line||'{}');if(value.ok!==true)throw new Error(value.error||'Hermes voice returned no audio.');settled=true;resolve(value);}catch(error){reject(Object.assign(new Error('Hermes voice returned an invalid result.'),{cause:error,status:502}));}
        });
        child.stdin.end(JSON.stringify({text:value,voice})+'\n');
      });
      signal?.throwIfAborted();
      const audio=await fsp.readFile(audioPath);
      if(audio.length<128||audio.length>15_000_000)throw Object.assign(new Error('Hermes voice returned audio outside the supported size.'),{status:502});
      return{audio:audio.toString('base64'),mime:'audio/mpeg'};
    }finally{
      clearTimeout(timer);signal?.removeEventListener('abort',cancel);
      if(!settled&&!child.killed&&child.exitCode===null)child.kill();
      await fsp.rm(folder,{recursive:true,force:true}).catch(()=>{});
    }
  }
  return{status,speak};
}

module.exports={createHermesVoice,VOICES};
