'use strict';
const {canonicalMultilingual}=require('./multilingual-commands.cjs');
// Strip request framing only; never rewrite the payload or quoted literal text.
function normalizeCommand(value){
 let text=String(value||'').trim();
 for(let i=0;i<3;i++){
  const next=text.replace(/^(?:(?:hey|hello)[, ]+)?stonic\s*[,!:]?\s+/i,'').replace(/^(?:please[, ]+|(?:can|could|would|will) you (?:please )?|help me (?:to )?|I (?:want|need) you to |I'd like you to )/i,'');
  const localized=next.replace(/^(?:براہ کرم|برائے مہربانی|مہربانی کر کے|कृपया|मेहरबानी करके|meharbani karke|zara)\s+/iu,'').replace(/^(?:سٹونک|स्टोनिक)\s*[,،!:]?\s+/u,'');
  if(localized===text)break;text=localized.trim();
 }
 return canonicalMultilingual(text);
}
function taskReference(text,{runs=[],chatId}={}){
 const {failed}=require('./local-tool-planner.cjs');
 const command=normalizeCommand(text),match=command.match(/^(read|open|show)\s+(?:(?:it|that|this)|(?:that|this|the)\s+(file|website|site))(\s+and\s+(?:summari[sz]e|explain)\b[\s\S]*)?[.!?]?$/i);
 if(!match)return null;
 const kind=match[1].toLowerCase(),wanted=match[2]?.toLowerCase(),suffix=match[3]||'';
 const run=chatId?runs.find(r=>r.owner==='stonic'&&r.chatId===chatId):null;
 const refs=[];
 for(const h of run?.history||[]){
  if(h.result==null||failed(h.result))continue;
  const name=String(h.name||'').replace(/^hermes_/,'');
  if(['read_file','write_file','patch','patch_file'].includes(name)&&typeof h.args?.path==='string'&&!h.args.path.includes('"'))refs.push({type:'file',value:h.args.path});
  if(name==='browser'&&['open','new_tab'].includes(h.args?.action)&&typeof h.args.url==='string')try{const url=new URL(h.args.url);if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password)refs.push({type:'website',value:url.href});}catch{}
 }
 const candidates=[...new Map(refs.filter(ref=>kind==='read'?ref.type==='file':wanted?ref.type===(wanted==='file'?'file':'website'):true).map(ref=>[ref.type+':'+ref.value,ref])).values()];
 if(candidates.length!==1)return{content:candidates.length?'Which '+(wanted||(kind==='read'?'file':'item'))+' do you mean? '+candidates.slice(0,3).map(ref=>ref.value).join(', '):'Which '+(kind==='read'?'file':wanted||'item')+' should I '+kind+'? Give its name or URL.',needsInput:true};
 const ref=candidates[0],prompt=ref.type==='website'?'Open '+ref.value+suffix:((kind==='read'?'Read':'Open')+' "'+ref.value+'"'+suffix);
 return{prompt,reference:{runId:run.id,type:ref.type,value:ref.value}};
}
module.exports={normalizeCommand,taskReference};
