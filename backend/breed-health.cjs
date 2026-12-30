const fs=require('node:fs/promises');
const path=require('node:path');

const BASE_URL='https://breedhealthscore.com';
const DOCS_URL=BASE_URL+'/developers/';
const LICENSE_URL='https://creativecommons.org/licenses/by/4.0/';
const CACHE_TTL_MS=24*60*60*1000;
const MAX_RESPONSE_BYTES=1_000_000;
const DEFAULT_ATTRIBUTION='Breed Health Score (breedhealthscore.com); lifespan data from McMillan et al. 2024, CC-BY 4.0.';

function normalizeName(value){return String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().replace(/[^a-z0-9]/g,'');}
function cleanText(value,max=500){return String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);}
function allowedBreedUrl(value,slug){try{const url=new URL(value);if(url.protocol==='https:'&&url.hostname==='breedhealthscore.com'&&!url.username&&!url.password)return url.href;}catch{}return BASE_URL+'/breed/'+encodeURIComponent(slug)+'/';}
function safeBreed(value){
  if(!value||typeof value!=='object')return null;
  const name=cleanText(value.breed,120),slug=String(value.slug||'');
  if(!name||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return null;
  const conditions=Array.isArray(value.conditions)?value.conditions.filter(item=>typeof item==='string').slice(0,20).map(item=>cleanText(item,120)):[];
  const numeric=value=>value===null||value===undefined||value===''?null:Number.isFinite(Number(value))?Number(value):null;
  const components=value.components&&typeof value.components==='object'?Object.fromEntries(['longevity','conformation','burden'].filter(key=>numeric(value.components[key])!==null).map(key=>[key,Math.max(0,Math.min(100,numeric(value.components[key])))])):{};
  const lifespan=numeric(value.median_lifespan_years),score=numeric(value.health_score),severe=numeric(value.severe_count);
  return{breed:name,slug,url:allowedBreedUrl(value.url,slug),median_lifespan_years:lifespan===null?null:Math.max(0,Math.min(50,lifespan)),size:cleanText(value.size,32)||null,weight_kg:cleanText(value.weight_kg,40)||null,brachycephalic:typeof value.brachycephalic==='boolean'?value.brachycephalic:null,conditions,health_score:score===null?null:Math.max(0,Math.min(100,score)),grade:/^[A-E]$/.test(value.grade)?value.grade:null,severe_count:severe===null?null:Math.max(0,Math.min(100,severe)),components};
}

function createBreedHealth({dataDir,fetchImpl=fetch}){
  const cachePath=path.join(dataDir,'integrations','breed-health-cache.json');
  let index=null,details={},updatedAt=null,lastCheckedAt=null,lastFetchError='',indexRequest=null,writeQueue=Promise.resolve();
  try{
    const raw=require('node:fs').readFileSync(cachePath,'utf8'),saved=JSON.parse(raw);
    if(Array.isArray(saved.breeds)&&saved.breeds.length){index=saved.breeds.map(safeBreed).filter(Boolean);details=saved.details&&typeof saved.details==='object'?saved.details:{};updatedAt=saved.updatedAt||null;}
  }catch{}

  function saveCache(){
    if(!index)return Promise.resolve();
    const snapshot=JSON.stringify({version:1,updatedAt,breeds:index,details});
    writeQueue=writeQueue.catch(()=>{}).then(async()=>{await fs.mkdir(path.dirname(cachePath),{recursive:true});const temporary=cachePath+'.tmp';await fs.writeFile(temporary,snapshot,{mode:0o600});await fs.rename(temporary,cachePath);});
    return writeQueue;
  }

  async function fetchJson(apiPath,signal){
    const url=new URL(apiPath,BASE_URL);
    if(url.origin!==BASE_URL)throw new Error('Breed data request was rejected.');
    const timeout=AbortSignal.timeout(12000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
    const response=await fetchImpl(url.href,{headers:{Accept:'application/json','User-Agent':'Stonic-2-Breed-Health-Connector'},signal:combined,redirect:'error'});
    if(!response.ok)throw new Error('Breed Health Score returned HTTP '+response.status+'.');
    const length=Number(response.headers?.get?.('content-length')||0);
    if(length>MAX_RESPONSE_BYTES)throw new Error('Breed Health Score response was too large.');
    const text=await response.text();
    if(text.length>MAX_RESPONSE_BYTES)throw new Error('Breed Health Score response was too large.');
    let data;try{data=JSON.parse(text);}catch{throw new Error('Breed Health Score returned invalid JSON.');}
    return data;
  }

  async function loadIndex({refresh=false,signal}={}){
    const fresh=index&&updatedAt&&Date.now()-Date.parse(updatedAt)<CACHE_TTL_MS;
    if(!refresh&&fresh)return index;
    if(indexRequest){try{await indexRequest;return index;}catch(error){lastCheckedAt=new Date().toISOString();lastFetchError=cleanText(error.message,180);if(index)return index;throw error;}}
    indexRequest=(async()=>{
      const envelope=await fetchJson('/api/breeds.json',signal);
      if(!Array.isArray(envelope.breeds)||!envelope.breeds.length)throw new Error('Breed Health Score returned an empty breed list.');
      const next=envelope.breeds.map(safeBreed).filter(Boolean);
      if(!next.length)throw new Error('Breed Health Score data could not be read.');
      index=next;details={};updatedAt=new Date().toISOString();lastCheckedAt=updatedAt;lastFetchError='';await saveCache();return index;
    })().finally(()=>{indexRequest=null;});
    try{return await indexRequest;}catch(error){lastCheckedAt=new Date().toISOString();lastFetchError=cleanText(error.message,180);if(index)return index;throw error;}
  }

  async function detailFor(entry,signal){
    const stored=details[entry.slug];
    if(stored&&stored.at&&Date.now()-Date.parse(stored.at)<CACHE_TTL_MS){const full=safeBreed(stored.breed);if(full)return full;}
    try{
      const envelope=await fetchJson('/api/v1/breeds/'+encodeURIComponent(entry.slug)+'.json',signal),full=safeBreed(envelope?.breed);
      if(!full||full.slug!==entry.slug)throw new Error('The breed detail response did not match the requested breed.');
      details[entry.slug]={at:new Date().toISOString(),breed:full};await saveCache();return full;
    }catch(error){
      signal?.throwIfAborted();
      return{...entry,detailUnavailable:true,detailError:cleanText(error.message,180)};
    }
  }

  async function lookup(names,{signal}={}){
    const requested=(Array.isArray(names)?names:[names]).map(value=>cleanText(value,120)).filter(Boolean);
    if(!requested.length)throw new Error('Name one or more dog breeds.');
    if(requested.length>4)throw new Error('Compare up to four breeds at a time.');
    await loadIndex({signal});signal?.throwIfAborted();
    const matched=[],notFound=[],suggestions=new Map();
    for(const name of requested){
      const normalized=normalizeName(name);
      const exact=index.find(item=>normalizeName(item.breed)===normalized||normalizeName(item.slug)===normalized);
      if(exact){if(!matched.some(item=>item.slug===exact.slug))matched.push(exact);continue;}
      notFound.push(name);
      if(normalized.length>=3){const candidates=index.filter(item=>normalizeName(item.breed).includes(normalized)||normalizeName(item.slug).includes(normalized)).slice(0,5);if(candidates.length)suggestions.set(name,candidates.map(item=>({breed:item.breed,slug:item.slug})));}
    }
    const breeds=await Promise.all(matched.map(item=>detailFor(item,signal)));
    return{ok:!notFound.length,breeds,notFound,suggestions:Object.fromEntries(suggestions),updatedAt,stale:!!(updatedAt&&Date.now()-Date.parse(updatedAt)>=CACHE_TTL_MS),error:lastFetchError||null,attribution:DEFAULT_ATTRIBUTION,license:'CC-BY-4.0',licenseUrl:LICENSE_URL,docsUrl:DOCS_URL,medicalNote:'Population-level reference data only; it is not veterinary advice or an individual dog health prediction.'};
  }

  async function search(query='',{limit=20,refresh=false,signal}={}){
    await loadIndex({refresh,signal});
    const needle=normalizeName(cleanText(query,120));
    const matches=(needle?index.filter(item=>normalizeName(item.breed).includes(needle)||normalizeName(item.slug).includes(needle)):index).slice(0,Math.max(1,Math.min(40,Number(limit)||20)));
    return{items:matches,total:index.length,updatedAt,stale:!!(updatedAt&&Date.now()-Date.parse(updatedAt)>=CACHE_TTL_MS),error:lastFetchError||null,source:BASE_URL,docsUrl:DOCS_URL,attribution:DEFAULT_ATTRIBUTION,license:'CC-BY-4.0',licenseUrl:LICENSE_URL};
  }

  async function refresh(signal){await loadIndex({refresh:true,signal});return status();}
  function status(){const stale=!!(updatedAt&&Date.now()-Date.parse(updatedAt)>=CACHE_TTL_MS);return{available:!!index,connected:!!index&&!!lastCheckedAt&&!lastFetchError,breedCount:index?.length||0,updatedAt,checkedAt:lastCheckedAt,cached:!!index,stale,error:lastFetchError||null,source:BASE_URL,docsUrl:DOCS_URL,license:'CC-BY-4.0'};}
  return{lookup,search,refresh,status,async close(){await writeQueue.catch(()=>{});}};
}

module.exports={createBreedHealth,normalizeName};
