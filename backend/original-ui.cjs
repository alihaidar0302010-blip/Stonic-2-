// Mount the preserved 3.1.19 components without starting the vendor application.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {adaptOriginalVoiceRenderer,originalVoiceFrontend}=require('./original-voice-ui.cjs');
const VERSION='3.1.19',RENDERER='index-CerpdyQV.js',CSS='index-Bk21F76i.css';
const CSS_SHA256='387a1debeeb6a93054bca5cc50c06209187284845b87426e209e9926159e5a19';
const SHA256='e6047c7da76377260fa40b677cd3247b1743c542a994c8623edc89336a4c2b32';
function replaceOnce(source,from,to){if(source.split(from).length!==2)throw new Error('Original UI integration point changed: '+from.slice(0,80));return source.replace(from,to);}
function createOriginalUi(root){
 let compiled;
 function renderer(){if(compiled)return compiled;let source=fs.readFileSync(path.join(root,'reference/original/dist/assets',RENDERER),'utf8');if(crypto.createHash('sha256').update(source).digest('hex')!==SHA256)throw new Error('The original renderer does not match the verified 3.1.19 source.');
  if(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'reference/original/dist/assets',CSS))).digest('hex')!==CSS_SHA256)throw new Error('The original stylesheet no longer matches 3.1.19.');
  source=adaptOriginalVoiceRenderer(source);
  source=source.replace(/from"\.\//g,'from"/assets/');
  source=replaceOnce(source,'new URL("particles.worker-BuS4w4Gk.js",import.meta.url)','new URL("/assets/particles.worker-BuS4w4Gk.js",import.meta.url)');
  source=replaceOnce(source,'new URL("ticker.worker-CVyXeOnM.js",import.meta.url)','new URL("/assets/ticker.worker-CVyXeOnM.js",import.meta.url)');
  source=source.replaceAll('"logo_withoutbackground.png"','"/logo_withoutbackground.png"');
  source=source.replaceAll('"audio/','"/audio/');
  // Keep the original satellite chrome, with a browser-compatible local viewport.
  source=replaceOnce(source,'children:"Stonic Monitor"','children:n?"God’s Eye View":"Stonic Monitor"');
  source=replaceOnce(source,'document[Y(495)]("webview")','window.__originalBridge.satelliteView()');
  source=replaceOnce(source,'document[W(504)]("webview")','window.__originalBridge.townView()');
  source=replaceOnce(source,'async function $v({showDetails:x}={}){const t=If;','async function $v({showDetails:x}={}){window.__originalBridge.screen("settings","subscription");return;const t=If;');
  source=replaceOnce(source,'const a=$A,[s,c]=p.useState(!1),[r,o]=p.useState("")','const a=$A,[s,c]=p.useState(!1),[r,o]=p.useState(window.__originalBridge.data.profile.name||"Local profile")');
  source=replaceOnce(source,'className:a(338),children:a(382)','className:a(338),children:"Local profile"');
  source=replaceOnce(source,'onClick:F,className:a(345)','onClick:()=>window.__originalBridge.screen("settings","engine"),className:a(345)');
  source=replaceOnce(source,'l.jsx(Wi,{size:14}),a(394)','l.jsx(Wi,{size:14}),"Manage AI connections"');
  source=replaceOnce(source,'sGe=x=>{const t=al,e=Is.library','sGe=x=>{window.__originalBridge.removeVisual(x);const t=al,e=Is.library');
  source=replaceOnce(source,'const e=aI,n=p.useSyncExternalStore(Yee,Eee)','const e=aI,n=p.useSyncExternalStore(window.__originalBridge.subscribeWork,window.__originalBridge.getWork)');
  source=replaceOnce(source,'await kee(w)','await window.__originalBridge.stopWork(w)');
  source=replaceOnce(source,'await lRe()','await window.__originalBridge.stopWork()');
  source=replaceOnce(source,'rUe=Pc[h0(520)](iUe)','rUe=Pc[h0(520)](LocalOriginalMessage)');
  source=replaceOnce(source,'onOpenBetaSettings:()=>{y(),z(!0)},betaSettingsReady:!!X?.[v(173)]','onOpenBetaSettings:()=>{y();window.__originalBridge.screen("voice-settings")},betaSettingsReady:true');
  // Only the isolated settings component uses the independent application's engine state.
  source=replaceOnce(source,'{license:I0,engine:Ue}=EHe()','{license:I0,engine:Ue}={license:{byok:false},engine:"byok"}');
  source=replaceOnce(source,'c({gemini:!!H[0],openrouter:!!H[1]})','c({gemini:!!H[0]||window.__originalBridge.data.smart.gemini.configured,openrouter:!!H[1]||window.__originalBridge.data.computer.configured})');
  source=replaceOnce(source,'LHe=(x,t,e)=>x===La(251)?RHe(t):vHe(t,{probe:e})','LHe=(x,t,e)=>window.__originalBridge.validateKey(x,t,e)');
  source=replaceOnce(source,'L=Op(),z=p.useRef(!1)','L=false,z=p.useRef(!1)');
  source=replaceOnce(source,'x0=()=>{Ge(),t(),r4e()}','x0=()=>{Ge();window.__originalBridge.screen("characters")}');
  source=replaceOnce(source,'onClick:We,className:','onClick:We,disabled:!v,title:"Manage your Gemini connection under AI Engine",className:');
  source=replaceOnce(source,'"Securely Authenticated"','"Local profile"');
  source=replaceOnce(source,'A ChatGPT page opened in your browser. Enter this code there to connect.','Manage your Gemini API key under AI Engine.');
  source=replaceOnce(source,'x0=We=>{const De=W;if(k){if(!F){','x0=We=>{const De=W;window.__originalBridge.setPersona(We);if(k)jq(k,We);if(k){if(!F){');
  source=replaceOnce(source,'So=async(x,t=Bx())=>{const e=n0;if(x?.[e(295)])try{await x[e(295)]("write-bootstrap-file",{filename:e(264),content:ZQ(t)})}catch(n){console[e(271)]("[Characters] SOUL.md sync failed:",n)}}','So=async(x,t=Bx())=>window.__originalBridge.applyCharacter({...t,name:YN(t.id)?.name||t.name,prompt:ZQ(t)})');
  // Preview mode is already supplied by the original. Finish its local questions at our setup handoff.
  source=replaceOnce(source,'onDone:()=>L(W(n?249:241))','onDone:()=>de()');
  source=replaceOnce(source,'onComplete(te.current[We(257)],"",mge(te[We(217)][We(275)]))','onComplete(te.current[We(257)],"",mge(te[We(217)][We(275)]),te.current[We(223)])');
  source=replaceOnce(source,'l.jsx(u4e,{email:v,balance:m,openExternalLink:re,playClick:Ge,onRefreshBalance:()=>{const ue=d;b(null),wI(Ce)[ue(245)](b)}})','l.jsx("div",{className:"space-y-6",children:l.jsx("p",{className:"text-white/60",children:"Stonic Cloud subscriptions belong to the original service. This workspace uses your own Gemini API key and ElevenLabs voice key."})})');
  const entry='const CK=wse();sie.createRoot(document[zm(406)](zm(412)))[zm(409)](CK===zm(408)?l.jsx(JCe,{}):CK===zm(417)?l.jsx(tSe,{}):l.jsx(WCe,{}));';
  source=replaceOnce(source,entry,`
await window.__originalBridge.ready;
Uge(window.__originalBridge.data.settings.clapEnabled===true);
if(window.__originalBridge.data.settings.characterId&&hl(window.__originalBridge.data.settings.characterId)){GQ(window.__originalBridge.data.settings.characterId);fQ(hl(window.__originalBridge.data.settings.characterId).gender,true);}
window.__originalState=()=>({clap:ak(),awareness:oc(),camera:_D()});
${fs.readFileSync(path.join(root,'frontend/original-awareness.js'),'utf8')}
${originalVoiceFrontend(root)}
${fs.readFileSync(path.join(root,'frontend/original-provider-settings.js'),'utf8')}
${fs.readFileSync(path.join(root,'frontend/original-task-controls.js'),'utf8')}
${fs.readFileSync(path.join(root,'frontend/original-workspace.js'),'utf8')}
function LocalOriginalRoot(){
 const bridge=window.__originalBridge,[profile,setProfile]=p.useState(bridge.data.profile);
 const screen=new URLSearchParams(location.search).get('screen');
 if(screen==='presence')return l.jsx(JCe,{});
 if(screen==='wallpaper')return l.jsx(tSe,{});
 if(screen==='workspace')return l.jsx(LocalWorkspace,{});
 if(screen==='characters')return l.jsx($9e,{isOpen:true,onClose:()=>bridge.close()});
 if(screen==='memory')return l.jsx(K9e,{isOpen:true,onClose:()=>bridge.close()});
 if(screen==='skills')return l.jsx(iQe,{isOpen:true,onClose:()=>bridge.close()});
 if(screen==='voice-settings')return l.jsx(LocalOriginalVoiceSettings,{onClose:()=>bridge.close()});
 if(screen==='setup')return l.jsx(Mte,{preview:true,authValid:false,email:null,needsPlan:false,plans:[],networkError:false,checkingAuth:false,loginPending:false,authError:'',loginUrl:'',onLeadCapture:async()=>{},retryConnection:async()=>{},loginWithGoogle:()=>bridge.advanced('account'),cancelLogin:async()=>{},logout:async()=>{},checkAccessStatus:async()=>false,onComplete:async(name,age,answers,characterId)=>{await bridge.finishSetup({name,age,answers,characterId,character:hl(characterId)?{...hl(characterId),name:YN(characterId)?.name||hl(characterId).name,prompt:ZQ(hl(characterId))}:null});}});
 return l.jsx(aQe,{isOpen:true,initialTab:new URLSearchParams(location.search).get('tab')||'engine',onClose:()=>bridge.close(),userProfile:profile,handleUpdateProfile:(field,value)=>{setProfile(current=>({...current,[field]:value}));bridge.editProfile(field,value);},onStartTour:()=>bridge.tour()});
}
sie.createRoot(document.getElementById('root')).render(l.jsx(LocalOriginalRoot,{}));
`);
  compiled=source;return compiled;
 }
 return{version:VERSION,renderer,css:CSS,sourceHash:SHA256};
}
module.exports={createOriginalUi,replaceOnce,VERSION,RENDERER,CSS,SHA256,CSS_SHA256};


