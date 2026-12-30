(function(root){
 'use strict';
 function encodeWav(samples,sampleRate){
  if(!(samples instanceof Float32Array)||!Number.isFinite(sampleRate)||sampleRate<16000||sampleRate>192000)throw Error('Invalid microphone samples.');
  const count=Math.floor(samples.length*16000/sampleRate),buffer=new ArrayBuffer(44+count*2),view=new DataView(buffer),write=(offset,value)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
  write(0,'RIFF');view.setUint32(4,36+count*2,true);write(8,'WAVE');write(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);write(36,'data');view.setUint32(40,count*2,true);
  for(let i=0;i<count;i++){const begin=Math.floor(i*sampleRate/16000),end=Math.min(samples.length,Math.floor((i+1)*sampleRate/16000));let sum=0;for(let j=begin;j<end;j++)sum+=samples[j];const value=Math.max(-1,Math.min(1,sum/Math.max(1,end-begin)));view.setInt16(44+i*2,value<0?value*32768:value*32767,true);}return new Uint8Array(buffer);
 }
 function createEndpointDetector({sampleRate,pauseMs=650,minimumSpeechMs=220,maxMs=20000}={}){
  let noise=.006,pre=[],frames=[],voiced=0,quiet=0,duration=0,speech=0;
  function reset(){pre=[];frames=[];voiced=0;quiet=0;duration=0;speech=0;}
  function push(input,{blocked=false}={}){
   if(blocked){reset();return null;}const frame=new Float32Array(input),ms=frame.length/sampleRate*1000;let sum=0;for(const n of frame)sum+=n*n;const rms=Math.sqrt(sum/frame.length),threshold=Math.max(.014,noise*3);
   if(!frames.length&&rms<threshold)noise=Math.max(.002,Math.min(.025,noise*.97+rms*.03));
   pre.push(frame);if(pre.length>5)pre.shift();
   if(rms>threshold){voiced+=ms;quiet=0;speech+=ms;}else{quiet+=ms;if(!frames.length)voiced=0;}
   if(!frames.length&&voiced>=minimumSpeechMs){frames=[...pre];duration=frames.reduce((total,f)=>total+f.length/sampleRate*1000,0);}
   else if(frames.length){frames.push(frame);duration+=ms;}
   if(frames.length&&(quiet>=pauseMs||duration>=maxMs)){const accepted=speech>=minimumSpeechMs,all=accepted?new Float32Array(frames.reduce((total,f)=>total+f.length,0)):null;if(all){let offset=0;for(const f of frames){all.set(f,offset);offset+=f.length;}}reset();return all;}
   return null;
  }
  return{push,reset};
 }
 const api={encodeWav,createEndpointDetector};if(typeof module==='object'&&module.exports)module.exports=api;else root.stonicOfflineAudio=api;
})(typeof window==='object'?window:globalThis);
