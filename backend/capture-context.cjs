'use strict';
const crypto=require('node:crypto');
function detectCaptureRequest(text){const value=String(text||'').trim();if(!/^(?:please\s+)?(?:tell me(?: more)? about|tell me what(?:'s| is)|analy[sz]e|look at|check|see|read|describe|what(?:'s| is)|can you (?:look at|see|read|check))\b/i.test(value))return null;if(/\b(?:my|the)\s+(?:screen|desktop|window)\b/i.test(value))return'screen';if(/\b(?:my camera|my webcam|look at me|see me)\b/i.test(value))return'camera';return null;}
function missingImageReference(messages){
 const latest=[...(messages||[])].reverse().find(m=>m?.role==='user');const content=latest?.content;
 if(Array.isArray(content)&&content.some(p=>p?.type==='image_url'&&typeof p.image_url?.url==='string'&&/^data:image\/(?:png|jpeg|webp);base64,/.test(p.image_url.url)))return false;
 const text=typeof content==='string'?content:Array.isArray(content)?content.filter(p=>p?.type==='text').map(p=>p.text).join(' '):'';
 return /^(?:please\s+)?(?:tell me(?: more)? about|describe|analy[sz]e|look at|read|explain|what|can you)\b/i.test(text)&&/\b(?:this|that|attached|shared|uploaded|my)\s+(?:image|photo|picture|screenshot|attachment)\b/i.test(text)&&!detectCaptureRequest(text);
}
const MISSING_IMAGE_REPLY='I don’t have an image attached to this message. Attach it with the paperclip, or ask me to look at your screen and approve the preview.';
function createCaptureContext({emit,isLocked=()=>false,timeoutMs=90000}){
 const pending=new Map();
 function request(kind,{signal}={}){signal?.throwIfAborted();if(isLocked())throw new Error('Unlock Stonic before sharing a screen or camera image.');if(!['screen','camera'].includes(kind)||pending.size>=2)throw new Error('Finish the current image-sharing request first.');
  return new Promise((resolve,reject)=>{const id=crypto.randomUUID(),token=crypto.randomBytes(24).toString('hex');let timer;const finish=(error,value)=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);pending.delete(id);emit('context.capture-finished',{id});error?reject(error):resolve(value);};const abort=()=>finish(new Error('Image sharing stopped.'));pending.set(id,{token,finish});timer=setTimeout(()=>finish(new Error('Image sharing timed out. No image was sent.')),timeoutMs);timer.unref?.();signal?.addEventListener('abort',abort,{once:true});emit('context.capture-request',{id,token,kind});});
 }
 function complete(input){const entry=pending.get(input?.id);if(!entry||typeof input.token!=='string'||input.token!==entry.token)throw new Error('This image-sharing request has expired.');if(isLocked()){entry.finish(new Error('Stonic is locked. No image was shared.'));return{ok:false};}if(input.cancelled){entry.finish(new Error('Image sharing cancelled. No image was sent.'));return{ok:true};}
  const image=input.image;if(typeof image!=='string'||image.length>5500000||!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(image))throw new Error('Choose one PNG or JPEG image smaller than 4 MB.');const bytes=Buffer.from(image.slice(image.indexOf(',')+1),'base64');if(bytes.length>4*1024*1024||!(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes[0]===255&&bytes[1]===216&&bytes[2]===255))throw new Error('The shared image is not a valid PNG or JPEG.');entry.finish(null,{type:'image_url',image_url:{url:image}});return{ok:true};
 }
 function cancel(){for(const entry of [...pending.values()])entry.finish(new Error('Image sharing stopped.'));}
 return{request,complete,cancel};
}
module.exports={detectCaptureRequest,createCaptureContext,missingImageReference,MISSING_IMAGE_REPLY};
