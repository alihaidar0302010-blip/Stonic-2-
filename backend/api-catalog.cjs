const fs=require('node:fs');
const path=require('node:path');

const SOURCE_URL='https://raw.githubusercontent.com/public-apis/public-apis/master/README.md';
const SOURCE_PAGE='https://github.com/public-apis/public-apis';
const CACHE_TTL_MS=6*60*60*1000;
const MAX_README_CHARS=1_500_000;

function clean(value,max=1200){
  return String(value??'').replace(/<[^>]*>/g,' ').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/`/g,'').replace(/\s+/g,' ').trim().slice(0,max);
}

function parseReadme(markdown){
  if(typeof markdown!=='string'||markdown.length>MAX_README_CHARS)throw new Error('Public API catalog response was too large.');
  const entries=[];
  let inIndex=false,category='';
  for(const rawLine of markdown.split(/\r?\n/)){
    const line=rawLine.trim();
    if(/^##\s+Index\s*$/.test(line)){inIndex=true;category='';continue;}
    if(inIndex&&/^##\s+/.test(line)){break;}
    if(!inIndex)continue;
    const heading=line.match(/^###\s+(.+)$/);
    if(heading){category=clean(heading[1],80);continue;}
    if(!category||!line.startsWith('|')||line.startsWith('|:'))continue;
    const cells=line.split('|').slice(1,-1).map(cell=>cell.trim());
    if(cells.length<5)continue;
    const titleMatch=cells[0].match(/^\[([^\]]{1,160})\]\((https?:\/\/[^\s)]+)\)$/i);
    if(!titleMatch)continue;
    let docsUrl;
    try{docsUrl=new URL(titleMatch[2]);}catch{continue;}
    if(!['https:','http:'].includes(docsUrl.protocol)||docsUrl.username||docsUrl.password)continue;
    const title=clean(titleMatch[1],160),description=clean(cells[1],1200),auth=clean(cells[2],80)||'Unknown',https=clean(cells[3],24)||'Unknown',cors=clean(cells[4],24)||'Unknown';
    if(!title)continue;
    entries.push({id:Buffer.from(`${category}\n${title}\n${docsUrl.href}`).toString('base64url'),title,description,category,auth,https,cors,url:docsUrl.href});
  }
  if(!entries.length)throw new Error('Could not find API listings in the public-apis README.');
  return entries;
}

function createApiCatalog({dataDir,fetchImpl=fetch}){
  const cacheFile=path.join(dataDir,'integrations','public-apis-catalog.json');
  let entries=[],updatedAt=null,inFlight=null;
  try{
    const saved=JSON.parse(fs.readFileSync(cacheFile,'utf8'));
    if(Array.isArray(saved.entries)&&saved.entries.length){entries=saved.entries;updatedAt=saved.updatedAt||null;}
  }catch{}

  async function refresh(){
    if(inFlight)return inFlight;
    inFlight=(async()=>{
      const response=await fetchImpl(SOURCE_URL,{headers:{Accept:'text/plain','User-Agent':'Stonic-API-Catalog'},signal:AbortSignal.timeout(15000),redirect:'error'});
      if(!response.ok)throw new Error(`GitHub returned HTTP ${response.status}.`);
      const length=Number(response.headers.get('content-length')||0);
      if(length>MAX_README_CHARS)throw new Error('Public API catalog response was too large.');
      const markdown=await response.text();
      const nextEntries=parseReadme(markdown),nextUpdatedAt=new Date().toISOString();
      const cache={source:SOURCE_PAGE,updatedAt:nextUpdatedAt,entries:nextEntries};
      await fs.promises.mkdir(path.dirname(cacheFile),{recursive:true});
      const temporary=cacheFile+'.tmp';
      await fs.promises.writeFile(temporary,JSON.stringify(cache),{mode:0o600});
      await fs.promises.rename(temporary,cacheFile);
      entries=nextEntries;updatedAt=nextUpdatedAt;
      return true;
    })().finally(()=>{inFlight=null;});
    return inFlight;
  }

  async function list(options={}){
    const force=options.refresh==='1'||options.refresh==='true';
    const isFresh=updatedAt&&Date.now()-Date.parse(updatedAt)<CACHE_TTL_MS;
    let refreshError='';
    if((force||!isFresh)&&!inFlight){try{await refresh();}catch(error){refreshError=error.message;}}
    else if(inFlight){try{await inFlight;}catch(error){refreshError=error.message;}}
    if(!entries.length)throw new Error(refreshError||'The Public APIs catalog is unavailable. Connect to the internet and retry.');

    const categories=[...new Set(entries.map(item=>item.category))].sort((a,b)=>a.localeCompare(b));
    const query=String(options.q||'').trim().toLocaleLowerCase().slice(0,160);
    const category=String(options.category||'').trim().slice(0,80);
    const auth=String(options.auth||'').trim().slice(0,80);
    const https=String(options.https||'').trim().slice(0,24);
    const cors=String(options.cors||'').trim().slice(0,24);
    const filtered=entries.filter(item=>{
      if(category&&!['Any','All categories'].includes(category)&&item.category!==category)return false;
      if(auth&&auth!=='Any'&&item.auth.toLocaleLowerCase()!==auth.toLocaleLowerCase())return false;
      if(https&&https!=='Any'&&item.https.toLocaleLowerCase()!==https.toLocaleLowerCase())return false;
      if(cors&&cors!=='Any'&&item.cors.toLocaleLowerCase()!==cors.toLocaleLowerCase())return false;
      if(query&&!`${item.title} ${item.description} ${item.category} ${item.auth}`.toLocaleLowerCase().includes(query))return false;
      return true;
    });
    const limit=Math.max(1,Math.min(100,Number.parseInt(options.limit,10)||30));
    const offset=Math.max(0,Math.min(filtered.length,Number.parseInt(options.offset,10)||0));
    return{items:filtered.slice(offset,offset+limit),total:filtered.length,catalogCount:entries.length,categories,authOptions:[...new Set(entries.map(item=>item.auth))].sort((a,b)=>a.localeCompare(b)),source:SOURCE_PAGE,updatedAt,stale:!!refreshError,error:refreshError||null,nextOffset:offset+limit<filtered.length?offset+limit:null};
  }

  return{list,refresh};
}

module.exports={createApiCatalog,parseReadme};
