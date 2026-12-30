'use strict';
const fs=require('node:fs/promises'),fsSync=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync,backup}=require('node:sqlite');
const FILES=new Set(['workspace.json','features.json','provider-secrets.enc','original-voice-profile.json','original-voice-settings.toml','projects-memory.json','notes-folders.json']);
const DIRS=new Set(['notes','skills','security','memory-core','hermes-agent','integrations']);
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function relativeName(value){if(typeof value!=='string'||value.length>450||value.includes('\\')||value.includes(':'))throw Error('Invalid backup entry.');const parts=value.split('/');if(parts.some(part=>!part||part==='.'||part==='..'||part.includes('\0')))throw Error('Invalid backup entry.');if(parts.length===1?!FILES.has(parts[0]):!DIRS.has(parts[0]))throw Error('Backup entry is outside workspace data.');return parts;}
async function regular(file){const stat=await fs.lstat(file);if(stat.isSymbolicLink())throw Error('Backup paths cannot contain symbolic links.');return stat;}
async function safeChild(base,relative){let value=base;for(const part of relative.split('/')){value=path.join(value,part);await regular(value);}return value;}
function createWorkspaceBackups({dataDir,before=async()=>{},now=Date.now}={}){
 const location=path.join(dataDir,'backups'),pendingFile=path.join(location,'pending-restore.json');let busy=false;
 const validId=id=>{if(typeof id!=='string'||!/^backup-[0-9]{13}-[a-f0-9]{12}$/.test(id))throw Error('Choose a valid backup.');return id;};
 async function ensure(){await fs.mkdir(dataDir,{recursive:true});await regular(dataDir);await fs.mkdir(location,{recursive:true});await regular(location);}
 async function load(id){validId(id);await ensure();const folder=await safeChild(location,id),file=await safeChild(folder,'manifest.json');const m=JSON.parse(await fs.readFile(file,'utf8'));if(m.version!==1||m.id!==id||!Array.isArray(m.entries)||m.entries.length>4000)throw Error('Invalid backup manifest.');return{folder,m};}
 async function validate(id){
  const {folder,m}=await load(id),seen=new Set();let bytes=0;
  for(const entry of m.entries){relativeName(entry.path);if(seen.has(entry.path)||!Number.isSafeInteger(entry.bytes)||entry.bytes<0||entry.bytes>128*1024*1024||!/^[a-f0-9]{64}$/.test(entry.sha256))throw Error('Invalid backup manifest.');seen.add(entry.path);bytes+=entry.bytes;if(bytes>512*1024*1024)throw Error('Backup exceeds the size limit.');const file=await safeChild(folder,'files/'+entry.path),data=await fs.readFile(file);if(data.length!==entry.bytes||hash(data)!==entry.sha256)throw Error('Backup verification failed for '+entry.path+'.');}
  if(!seen.has('workspace.json')&&!seen.has('features.json'))throw Error('Backup contains no workspace state.');
  return{ok:true,files:m.entries.length,bytes};
 }
 async function create({label='Manual backup'}={}){
  if(busy)throw Error('A backup operation is already running.');busy=true;
  try{await before();await ensure();const id='backup-'+now()+'-'+crypto.randomBytes(6).toString('hex'),folder=path.join(location,id),destination=path.join(folder,'files');await fs.mkdir(destination,{recursive:true});const entries=[];let total=0;
   async function copy(relative){
    const source=path.join(dataDir,...relative.split('/')),stat=await regular(source);
    if(stat.isDirectory()){for(const item of await fs.readdir(source)){if(['node_modules','.git','.venv','browser','browser-profile','downloads'].includes(item)||/\.(?:lock|log|tmp)$|-(?:wal|shm)$/.test(item))continue;await copy(relative+'/'+item);}return;}
    if(!stat.isFile())throw Error('Unsupported backup file.');relativeName(relative);if(stat.size>128*1024*1024||total+stat.size>512*1024*1024||entries.length>=4000)throw Error('Workspace backup is too large.');
    const target=path.join(destination,...relative.split('/'));await fs.mkdir(path.dirname(target),{recursive:true});
    if(/\.db$/.test(relative)){const db=new DatabaseSync(source,{readOnly:true});try{await backup(db,target);}finally{db.close();}}else await fs.copyFile(source,target);
    const data=await fs.readFile(target);total+=data.length;if(total>512*1024*1024)throw Error('Workspace backup is too large.');entries.push({path:relative,bytes:data.length,sha256:hash(data)});
   }
   for(const item of [...FILES,...DIRS])if(fsSync.existsSync(path.join(dataDir,item)))await copy(item);
   if(!entries.some(entry=>FILES.has(entry.path)))throw Error('There is no workspace data to back up.');
   const m={version:1,id,label:String(label).replace(/[\x00-\x1f]/g,' ').slice(0,100),createdAt:new Date(now()).toISOString(),entries};await fs.writeFile(path.join(folder,'manifest.json'),JSON.stringify(m,null,2),{flag:'wx',mode:0o600});await validate(id);
   return{backup:{id,label:m.label,createdAt:m.createdAt,files:entries.length,bytes:total,valid:true}};
  }finally{busy=false;}
 }
 async function list(){await ensure();const items=[];for(const id of (await fs.readdir(location)).filter(id=>/^backup-/.test(id)).sort().reverse().slice(0,50)){try{const{m}=await load(id);items.push({id,label:m.label,createdAt:m.createdAt,files:m.entries.length,bytes:m.entries.reduce((sum,item)=>sum+item.bytes,0),valid:null});}catch{items.push({id,valid:false});}}let pendingRestore=null;if(fsSync.existsSync(pendingFile)){await regular(pendingFile);const value=JSON.parse(await fs.readFile(pendingFile,'utf8'));pendingRestore={id:value.id,preparedAt:value.preparedAt};}return{items,pendingRestore,location,note:'Local backups include private workspace data and Windows-encrypted credentials. Keep them on this Windows account; validation checks every file before restore.'};}
 async function prepareRestore(id){if(busy)throw Error('A backup operation is already running.');await before();await validate(id);const value={id:validId(id),preparedAt:new Date(now()).toISOString()};const tmp=pendingFile+'.tmp';await fs.writeFile(tmp,JSON.stringify(value),{mode:0o600});await fs.rename(tmp,pendingFile);return{ok:true,restartRequired:true,note:'Restore is prepared for the next app start. Changes made after this point will be replaced; a recovery backup will be made first.'};}
 return{create,list,validate,prepareRestore,location};
}
async function applyPendingRestore({dataDir,onProgress=()=>{}}){
 const pending=path.join(dataDir,'backups','pending-restore.json');if(!fsSync.existsSync(pending))return{applied:false};await regular(dataDir);await regular(path.dirname(pending));await regular(pending);
 const {id}=JSON.parse(await fs.readFile(pending,'utf8')),manager=createWorkspaceBackups({dataDir});await manager.validate(id);
 // Take a consistent recovery point before opening the live application services.
 const source=path.join(dataDir,'backups',id,'files'),manifest=JSON.parse(await fs.readFile(path.join(dataDir,'backups',id,'manifest.json'),'utf8')),journalFile=path.join(dataDir,'backups','restore-journal.json');let previous=null;if(fsSync.existsSync(journalFile)){await regular(journalFile);previous=JSON.parse(await fs.readFile(journalFile,'utf8'));}let recoveryBackup;if(previous?.id===id&&!previous.finishedAt){await manager.validate(previous.recoveryBackup);recoveryBackup=previous.recoveryBackup;}else recoveryBackup=(await manager.create({label:'Before restoring '+id})).backup.id;
 const journal={id,recoveryBackup,startedAt:previous?.id===id?previous.startedAt:new Date().toISOString(),completed:[]};await fs.writeFile(journalFile,JSON.stringify(journal,null,2),{mode:0o600});
 const replaced=new Set();
 for(const entry of manifest.entries){const parts=relativeName(entry.path),top=parts[0];if(parts.length>1&&!replaced.has(top)){const old=path.join(dataDir,top);if(fsSync.existsSync(old)){await regular(old);await fs.rename(old,path.join(dataDir,'backups','prior-'+crypto.randomUUID()+'-'+top));}replaced.add(top);}
  const target=path.join(dataDir,...parts);await fs.mkdir(path.dirname(target),{recursive:true});if(fsSync.existsSync(target))await regular(target);const tmp=target+'.restore-'+crypto.randomUUID();await fs.copyFile(await safeChild(source,entry.path),tmp);await fs.rename(tmp,target);journal.completed.push(entry.path);await fs.writeFile(journalFile,JSON.stringify(journal,null,2),{mode:0o600});await onProgress({completed:journal.completed.length});}
 journal.finishedAt=new Date().toISOString();await fs.writeFile(journalFile,JSON.stringify(journal,null,2),{mode:0o600});await fs.rename(pending,path.join(dataDir,'backups','applied-'+Date.now()+'.json'));return{applied:true,id,recoveryBackup};
}
module.exports={createWorkspaceBackups,applyPendingRestore};
