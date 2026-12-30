// Adapt the preserved 3.1.19 Voice sheet to this application's own voice runtime.
const fs=require('node:fs'),path=require('node:path');
function once(source,from,to){if(source.split(from).length!==2)throw new Error('Original voice integration point changed: '+from.slice(0,100));return source.replace(from,to);}
function adaptOriginalVoiceRenderer(source){
  // Keep the exact original markup; add the independent application's brain to
  // its existing provider picker. No OAuth tokens or vendor entitlements enter it.
  source=once(source,'eK=[ot(474),"gemini","groq",ot(468)]','eK=["stonic",ot(474),"gemini","groq",ot(468)]');
  source=once(source,'O9={gemini:"",geminiBackup:"",anthropic:"",groq:"",openrouter:""}','O9={gemini:"",geminiBackup:"",anthropic:"",groq:"",openrouter:"",stonic:""}');
  source=once(source,'nK={anthropic:{status:ot(380)},gemini:{status:"idle"},groq:{status:"idle"},openrouter:{status:ot(380)}}','nK={stonic:{status:"idle"},anthropic:{status:ot(380)},gemini:{status:"idle"},groq:{status:"idle"},openrouter:{status:ot(380)}}');
  source=once(source,'R_e=({id:x,title:t,text:e,note:n,checked:a,onChange:s})=>','R_e=({id:x,title:t,text:e,note:n,checked:a,onChange:s,disabled:d=false})=>');
  source=once(source,'onClick:()=>s(!a),children:','disabled:d,"aria-disabled":d,onClick:()=>{if(!d)s(!a)},children:');
  const start=source.indexOf('v_e=({config:'),end=source.indexOf(';function $se(',start);
  if(start<0||end<0)throw new Error('Original Voice panel could not be isolated.');
  let panel=source.slice(start,end);
  panel=once(panel,'M(sG({code:Ze[D(405)]})[D(505)]);return','M(Ze.message||sG({code:Ze[D(405)]})[D(505)]);return');
  // Vendor Cloud cannot be selected without its original authenticated service.
  panel=once(panel,'onClick:()=>C(D),','onClick:()=>C(D),disabled:D==="cloud",title:D==="cloud"?"Stonic Cloud requires the original service. Use your own connections here.":void 0,');
  panel=once(panel,'y==="gemini"?l.jsx("p"','(y==="gemini"||y==="stonic")?l.jsx("p"');
  panel=once(panel,'children:"Uses your Gemini key from step 1 — one key runs everything."','children:y==="stonic"?"Uses your Gemini API key for brain and tasks, with ElevenLabs for speech output.":"Uses your Gemini key from step 1 — one key runs everything."');
  // The original engine implements this only with its Claude desktop agent.
  // Keep the original setting visible without promising behavior unavailable in
  // the independent runtime (which deliberately does not launch that agent).
  panel=once(panel,'checked:Y,onChange:','checked:Y,disabled:!0,onChange:');
  panel=once(panel,'note:"It can sometimes get this wrong. Say its name to get its attention."','note:"Requires the original Claude desktop agent. Unavailable with this copy’s own Stonic AI runtime."');
  return source.slice(0,start)+panel+source.slice(end);
}
function originalVoiceFrontend(root){return fs.readFileSync(path.join(root,'frontend','original-voice-settings.js'),'utf8');}
function createOriginalVoiceUi({voice}){
  return{
    async invoke(command,input={}){
      try{
        if(command==='voice-beta:get-config')return voice.settings();
        if(command==='voice-beta:save-config')return await voice.saveSettings(input);
        if(command==='voice-beta:check-provider')return await voice.checkProvider(input);
        if(command==='voice-beta:status')return{ok:true,...await voice.check()};
        if(command==='voice-beta:hangup')return{ok:true,...await voice.hangup()};
        return{ok:false,code:'unsupported_voice_action',message:'Use the Stonic AI voice controls for this action.'};
      }catch(error){return{ok:false,code:/^[a-z][a-z0-9_]{0,79}$/.test(error.code||'')?error.code:'bad_config',message:error.message||'Voice settings could not be saved.'};}
    },
  };
}
module.exports={adaptOriginalVoiceRenderer,originalVoiceFrontend,createOriginalVoiceUi};
