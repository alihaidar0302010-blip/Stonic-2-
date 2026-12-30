'use strict';
function clipReference(value,limit){
 const text=String(value||'');if(text.length<=limit)return text;
 const note=' […] ',tail=Math.max(0,Math.floor((limit-note.length)*.3)),head=Math.max(0,limit-note.length-tail);
 return text.slice(0,head)+note+(tail?text.slice(-tail):'');
}
function compactRecall(scoped,shared,{limit=600}={}){
 const records=[],seen=new Set();
 const add=(label,text)=>{const body=String(text||'').replace(/\s+/g,' ').trim();if(!body||seen.has(body))return;seen.add(body);records.push(label+': '+clipReference(body,280));};
 const local=(scoped||[]).flatMap(r=>r?.items||[]).flatMap(item=>item.kind==='turn'?[item,...(item.context||[]).map(entry=>({...entry,kind:'turn',when:entry.when||item.when}))]:[]).filter(item=>item.kind==='turn'&&item.speaker==='user').sort((a,b)=>(b.when||0)-(a.when||0)||(b.id||0)-(a.id||0));
 for(const [index,item]of local.entries())add(index===0?'Latest matching user message':'Older matching user message',item.text);
 for(const item of shared?.items||[])if(item.kind==='memory'&&!item.past)add('Saved memory',item.text);
 if(!records.length)return'';
 const header='Reference only; newer user corrections take precedence.\n',out=[];let room=limit-header.length;
 for(const record of records){if(room<45)break;const line=clipReference(record,room);out.push(line);room-=line.length+1;}
 return header+out.join('\n');
}
module.exports={clipReference,compactRecall};
