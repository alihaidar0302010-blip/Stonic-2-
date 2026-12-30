const {contextBridge,ipcRenderer}=require('electron');
const allowed=new Set(['notes/open-folder','context/capture-screen','skills/open-folder','companion/hide','companion/stop','companion/resize','voice/toggle','voice/interrupt','status','world-view/url','world-view/open','world-view/close','world-view/restart','presence/preferences','awareness/screenshot','show','floating','choose-folder','pick-and-read-files','settings','notify','voice-state','visual/export','visual/capture-page','update/check','update/download','awareness/status','awareness/snapshot']);
const presenceInvoke=new Set(['presence:get-state','presence:set-prefs','presence:go-desktop']);
const presenceSend=new Set(['presence:host-ready','presence:snapshot','presence:frame','presence:overlay-ready','presence:hit','presence:drag','presence:command','presence:open-main','presence:wallpaper-ready']);
const presenceEvents=new Set(['presence:state','presence:snapshot','presence:frame','presence:visible','presence:ghost','presence:host-config','presence:command','presence:wallpaper-active','presence:wallpaper-layout','presence:wallpaper-focus','presence:wallpaper-power']);
contextBridge.exposeInMainWorld('stonicDesktop',{
 call(action,input){if(!allowed.has(action))return Promise.reject(new Error('Unknown desktop action.'));return ipcRenderer.invoke('stonic:native',action,input);},
 onEvent(callback){if(typeof callback!=='function')return()=>{};const listener=(_,event)=>callback(event);ipcRenderer.on('native:event',listener);return()=>ipcRenderer.removeListener('native:event',listener);},
 presence:{
  invoke(channel,...args){if(!presenceInvoke.has(channel))return Promise.reject(new Error('Unknown desktop presence request.'));return ipcRenderer.invoke(channel,...args);},
  send(channel,...args){if(!presenceSend.has(channel))throw new Error('Unknown desktop presence signal.');ipcRenderer.send(channel,...args);},
  on(channel,callback){if(!presenceEvents.has(channel)||typeof callback!=='function')return()=>{};const listener=(_, ...args)=>callback(...args);ipcRenderer.on(channel,listener);return()=>ipcRenderer.removeListener(channel,listener);},
 },
});
