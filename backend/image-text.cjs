'use strict';
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),{spawn}=require('node:child_process');
const error=(message,status=503)=>Object.assign(Error(message),{status,code:'local_image_read_failed'});
function imageBytes(url){
 if(typeof url!=='string'||url.length>5500000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url))throw error('Attach a PNG, JPEG or WebP image smaller than 4 MB.',400);
 const bytes=Buffer.from(url.slice(url.indexOf(',')+1),'base64');if(bytes.length>4*1024*1024)throw error('Image is too large.',413);
 const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255,webp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';if(!png&&!jpeg&&!webp)throw error('The attachment is not a valid image.',400);
 if(png&&(bytes.length<24||bytes.readUInt32BE(16)>8192||bytes.readUInt32BE(20)>8192))throw error('Use an image under 8192 pixels in each dimension.',413);
 return{bytes,extension:png?'png':jpeg?'jpg':'webp'};
}
function createImageText({root,dataDir,isLocked=()=>false,spawnImpl=spawn,platform=process.platform}={}){
 const powershell=path.join(process.env.SYSTEMROOT||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),worker=path.join(root,'backend/image-text-worker.ps1');let checked=null;const controllers=new Set();
 function status(){return{available:platform==='win32'&&fs.existsSync(powershell)&&fs.existsSync(worker),verified:checked?.available===true,languages:checked?.languages||[],provider:'Windows local OCR',requiresInternet:false,capability:'text-extraction',note:'Reads visible text locally. It cannot identify objects, interpret diagrams or describe visual appearance; those need a configured vision model.'};}
 async function run(input,signal){
  if(isLocked())throw error('Unlock Stonic before reading an image.',423);if(!status().available)throw error('Windows image-text reading is unavailable.');signal?.throwIfAborted();
  const encoded=Buffer.from(await fsp.readFile(worker,'utf8'),'utf16le').toString('base64'),controller=new AbortController(),combined=AbortSignal.any([controller.signal,...(signal?[signal]:[])]);controllers.add(controller);
  try{return await new Promise((resolve,reject)=>{let out='',settled=false;const child=spawnImpl(powershell,['-NoProfile','-NonInteractive','-EncodedCommand',encoded],{windowsHide:true,stdio:['pipe','pipe','pipe']});const finish=(cause,value)=>{if(settled)return;settled=true;clearTimeout(timer);combined.removeEventListener('abort',abort);cause?reject(cause):resolve(value);};const abort=()=>{child.kill();finish(error('Image reading was stopped.',499));};const timer=setTimeout(()=>{child.kill();finish(error('Local image reading took too long.',504));},25000);combined.addEventListener('abort',abort,{once:true});child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{out+=chunk;if(out.length>100000){child.kill();finish(error('Image text exceeded the response limit.'));}});child.stderr.on('data',()=>{});child.once('error',()=>finish(error('Windows image-text reading could not start.')));child.once('close',code=>{if(settled)return;if(code)return finish(error('Windows could not read this image. Check the installed OCR languages and image size.'));try{const value=JSON.parse(out.replace(/^\uFEFF/,''));if(isLocked())throw error('Stonic was locked during image reading.',423);finish(null,value);}catch(cause){finish(cause.status?cause:error('Image reader returned invalid data.'));}});child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(input));if(combined.aborted)abort();});}finally{controllers.delete(controller);}
 }
 async function check(){checked=await run({action:'status'});return status();}
 async function read(url,{signal}={}){const{bytes,extension}=imageBytes(url);await fsp.mkdir(dataDir,{recursive:true});const folder=await fsp.mkdtemp(path.join(dataDir,'image-text-')),file=path.join(folder,'image.'+extension);try{await fsp.writeFile(file,bytes,{mode:0o600});const value=await run({action:'read',path:file},signal);return{text:String(value.text||'').slice(0,14000),language:String(value.language||''),provider:'Windows local OCR',limitations:status().note};}finally{await fsp.rm(folder,{recursive:true,force:true,maxRetries:5,retryDelay:60});}}
 return{status,check,read,close(){for(const controller of controllers)controller.abort();}};
}
module.exports={createImageText,imageBytes};
