const {Timeline}=require('./original-awareness-timeline.cjs');
const {normalizeNativeSnapshot,sanitizeEntry}=require('./original-awareness.cjs');
const clean=(v,max=200)=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max);
function onboarding(input,presets){
 const {cleanOnboardingAnswers}=require('../reference/original/electron/services/onboarding-answers.js');const answers=cleanOnboardingAnswers(input.answers);
 const character=presets.find(p=>p.id===input.characterId);
 if(input.characterId&&!character)throw new Error('Choose an available character.');
 return{profile:{...Object.fromEntries(['name','location','profession'].map(k=>[k,clean(input[k])])),...(answers?{onboardingAnswers:answers}:{}),...(input.age!==undefined?{age:clean(input.age,40)}:{})},character,completedAt:new Date().toISOString()};
}
function createAwarenessHistory({state,save,now=Date.now}){
 const timeline=new Timeline();timeline.load((state.awarenessTimeline||[]).map(e=>sanitizeEntry(e,now())).filter(Boolean),now());let away=false;
 const persist=async()=>{timeline.prune(now());state.awarenessTimeline=timeline.toJSON();await save();};
 return{
  read(){timeline.prune(now());return{items:[...timeline.toJSON()].reverse(),digest:timeline.digest(now()),enabled:state.settings.awareness===true};},
  async record(input){if(!state.settings.awareness)return;const t=now(),sample=normalizeNativeSnapshot(input,t);
   // The recovered manager owns video-aware away/back transitions. Reuse its
   // sanitized bounded diary instead of inventing idle events on top of it.
   if(Array.isArray(input.originalSnapshot?.entries)){
    const incoming=input.originalSnapshot.entries.slice(-600).filter(e=>!state.awarenessClearedAt||e?.t>state.awarenessClearedAt).map(e=>sanitizeEntry(e,t)).filter(Boolean);
    const merged=[...timeline.toJSON(),...incoming],seen=new Set();
    timeline.load(merged.filter(e=>{const key=JSON.stringify(e);if(seen.has(key))return false;seen.add(key);return true;}),t);away=sample.away;await persist();return;
   }
   if(input.event&&['lock','unlock','sleep','wake','suspend'].includes(input.event))timeline.add({t,kind:input.event==='suspend'?'sleep':input.event});
   else{const idle=sample.idleSeconds;if(sample.away&&!away){away=true;timeline.add({t,kind:'away'});}else if(!sample.away&&idle<10&&away){away=false;timeline.add({t,kind:'back'});}if(!sample.away&&sample.active)timeline.noteFocus(sample.active,t);}
   await persist();
  },
  async clear(){timeline.entries=[];away=false;state.awarenessTimeline=[];state.awarenessClearedAt=now();await save();}
 };
}
module.exports={clean,onboarding,createAwarenessHistory};
