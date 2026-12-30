'use strict';
const fs=require('node:fs');
const path=require('node:path');
const secureStore=require('./secure-store.cjs');

const SLOTS=['gemini','elevenlabs','voice','chat','computer'];
const INTERNAL_SLOTS=['dograh','godseye'];
const ALL_SLOTS=[...SLOTS,...INTERNAL_SLOTS];
const VOICE_KEYS=['gemini','gemini_backup','anthropic','groq','openrouter'];
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const copy=value=>value===undefined?null:structuredClone(value);
function failure(code,message){return Object.assign(new Error(message),{code,status:503});}
function invalid(){throw Object.assign(new Error('Enter a valid provider credential.'),{code:'invalid_saved_credential',status:400});}
function secret(value){if(typeof value!=='string'||!value.trim()||value.trim().length>8192||/[\u0000-\u001f\u007f]/.test(value))invalid();return value.trim();}
function slotName(slot){if(!ALL_SLOTS.includes(slot))throw Object.assign(new Error('Unknown provider credential.'),{code:'invalid_credential_slot',status:400});return slot;}
function normalize(slot,value){
  slotName(slot);
  if(slot==='gemini'||slot==='elevenlabs'||slot==='dograh')return secret(value);
  if(!plain(value))invalid();
  if(slot==='voice'){
    const result={};
    for(const name of VOICE_KEYS){const item=name==='gemini_backup'&&value[name]===undefined?value.geminiBackup:value[name];if(item!==undefined&&item!==null&&item!=='')result[name]=secret(item);}
    return Object.keys(result).length?result:null;
  }
  if(slot==='godseye'){
    if(!plain(value))invalid();
    const result={};
    for(const [name,item] of Object.entries(value)){
      if(!/^[A-Z][A-Z0-9_]{1,100}$/.test(name))invalid();
      result[name]=secret(item);
    }
    return Object.keys(result).length?result:null;
  }
  if(slot==='computer')return{key:secret(value.key)};
  if(typeof value.baseUrl!=='string'||value.baseUrl.length>2048)invalid();
  const baseUrl=value.baseUrl.trim();let url;try{url=new URL(baseUrl);}catch{invalid();}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)invalid();
  return{baseUrl,key:secret(value.key)};
}

// This object is private backend state. Its status() result alone is suitable
// for the renderer. The store encrypts the entire file under the Windows user;
// no credential is written to JSON settings or used as a command argument.
function createProviderSecrets({dataDir,store=secureStore}={}){
  if(typeof dataDir!=='string'||!dataDir)throw new TypeError('Provider secrets require a data folder.');
  const file=path.join(dataDir,'provider-secrets.enc');
  let slots={},available=false,readError=null,writeError=null,persisted=fs.existsSync(file);
  try{available=store?.encryptionAvailable?.()===true;}catch{}
  if(!available)readError=failure('credential_storage_unavailable','Windows secure storage is unavailable. Saved keys have been preserved.');
  else if(persisted){
    try{
      const saved=store.readObject(file);
      if(!plain(saved)||saved.version!==1||!plain(saved.slots))throw new Error();
      for(const slot of ALL_SLOTS)if(Object.hasOwn(saved.slots,slot)){
        try{const value=normalize(slot,saved.slots[slot]);if(value!==null)slots[slot]=value;}catch{/* Ignore malformed or unknown values without exposing them. */}
      }
    }catch{readError=failure('credential_storage_read_failed','Windows could not unlock the saved provider keys. The encrypted file has been preserved.');}
  }
  function write(next){
    if(readError)throw failure(readError.code,readError.message);
    if(JSON.stringify(next)===JSON.stringify(slots))return;
    try{store.writeObject(file,{version:1,slots:next});}
    catch{writeError=failure('credential_storage_write_failed','Windows could not save the provider keys securely. Existing saved keys have been preserved.');throw failure(writeError.code,writeError.message);}
    slots=next;persisted=true;writeError=null;
  }
  return{
    get(slot){slotName(slot);return readError?null:copy(slots[slot]);},
    read(){return readError?{}:copy(slots);},
    set(slot,value){slotName(slot);const normalized=normalize(slot,value);if(normalized===null){this.remove(slot);return null;}write({...slots,[slot]:normalized});return copy(normalized);},
    remove(slot){slotName(slot);if(readError)throw failure(readError.code,readError.message);if(!Object.hasOwn(slots,slot))return false;const next={...slots};delete next[slot];write(next);return true;},
    status(){const error=readError||writeError;return{available,readable:!readError,persisted,saved:Object.fromEntries(SLOTS.map(slot=>[slot,!readError&&Object.hasOwn(slots,slot)])),error:error?{code:error.code,message:error.message}:null};},
  };
}
module.exports={createProviderSecrets};
