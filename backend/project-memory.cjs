'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function createProjectMemory({dataDir,now=Date.now}={}){
 const file=path.join(dataDir,'projects-memory.json');let items=[];
 if(fs.existsSync(file)){const saved=JSON.parse(fs.readFileSync(file,'utf8'));if(!Array.isArray(saved.items))throw Error('Project memory needs recovery from a backup.');items=saved.items;}
 function save(){fs.mkdirSync(dataDir,{recursive:true});const temporary=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(temporary,JSON.stringify({version:1,items},null,2),{flag:'wx',mode:0o600});fs.renameSync(temporary,file);}
 function list(){return{items:structuredClone(items)};}
 function upsert(input){
  const title=String(input.title||'').trim(),details=String(input.details||'').trim(),status=input.status==='done'?'completed':input.status||'active';
  if(!title||title.length>100||!details||details.length>2400||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(title+details)||!['active','paused','completed'].includes(status))throw Error('Give the project a title, details up to 2,400 characters, and a valid status.');
  const existing=input.id?items.find(item=>item.id===input.id):null;if(input.id&&!existing)throw Error('Project not found.');
  if(!existing&&items.length>=100)throw Error('Keep up to 100 projects. Archive or remove one first.');
  const item={id:existing?.id||crypto.randomUUID(),title,details,status,createdAt:existing?.createdAt||new Date(now()).toISOString(),updatedAt:new Date(now()).toISOString(),source:'user-approved'};
  items=[item,...items.filter(old=>old.id!==item.id)];save();return{item:structuredClone(item)};
 }
 function remove(id){if(!items.some(item=>item.id===id))throw Error('Project not found.');items=items.filter(item=>item.id!==id);save();return{ok:true};}
 function recall(query,{limit=450}={}){
  const words=String(query||'').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[];
  const matches=items.filter(item=>item.status!=='completed').map(item=>({item,score:words.reduce((sum,word)=>sum+(item.title+' '+item.details).toLowerCase().includes(word),0)})).filter(row=>row.score>0).sort((a,b)=>b.score-a.score||b.item.updatedAt.localeCompare(a.item.updatedAt));
  return matches.slice(0,2).map(({item})=>'Approved project '+JSON.stringify(item.title)+' ('+item.status+'): '+item.details).join('\n').slice(0,limit);
 }
 return{list,upsert,remove,recall};
}
module.exports={createProjectMemory};
