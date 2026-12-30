/* Inject in the preserved renderer's module scope, before LocalWorkspace. */
oy.stonic='Stonic AI';
N_e.stonic='Uses your Gemini API key for brain and tasks, with ElevenLabs for speech output.';
w_e.stonic='Your AI';
// The original four-provider selector uses a single flex row. Wrap the extra
// independent provider without altering its controls, or the other voice rows.
const localVoiceProviderStyle=document.createElement('style');
localVoiceProviderStyle.textContent='.vb-seg[aria-label="Provider"]:has(>button:nth-child(5)){display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.vb-seg[aria-label="Provider"]:has(>button:nth-child(5)) button{width:100%}';
document.head.appendChild(localVoiceProviderStyle);
function LocalOriginalVoiceSettings({onClose}){
 const bridge=window.__originalBridge,host=parent!==window?parent:window;
 const [config,setConfig]=p.useState(null),[error,setError]=p.useState('');
 p.useEffect(()=>{let alive=true;bridge.invoke('voice-beta:get-config').then(value=>{if(!alive)return;if(value.ok)setConfig(value);else setError(value.message||'Voice settings could not be loaded.');}).catch(cause=>{if(alive)setError(cause.message);});return()=>{alive=false;};},[bridge]);
 const saved=p.useCallback(value=>{setConfig(value);void bridge.api('features/status').then(next=>{bridge.data={...bridge.data,...next};}).catch(()=>{});void host.workspace?.refresh();void window.__stonicWorkspace?.refresh();},[bridge]);
 if(error)return l.jsxs('div',{className:'vb-scope vb-sheet',role:'dialog','aria-modal':true,'aria-label':'Stonic Voice settings',children:[l.jsx('div',{className:'vb-sheet-backdrop',onClick:onClose}),l.jsxs('aside',{className:'vb-panel',children:[l.jsx('header',{className:'vb-panel-head',children:l.jsx('h2',{children:'Stonic Voice settings'})}),l.jsx('div',{className:'vb-panel-body',role:'alert',children:error}),l.jsx('footer',{className:'vb-panel-foot',children:l.jsx('button',{type:'button',className:'vb-save',onClick:onClose,children:'Close'})})]})]});
 return config?l.jsx(X_e,{beta:{config,live:host.stonicLiveVoice?.status().active===true,applyConfig:saved},onClose}):null;
}
