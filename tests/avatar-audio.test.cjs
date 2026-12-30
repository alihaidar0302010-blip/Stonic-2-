const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
test('original avatar reads the real speaker waveform and never the microphone during a reply',async()=>{
  const audio={speaking:true,listening:false,level:.6,aiAnalyser:{getByteFrequencyData:values=>values.fill(201),getByteTimeDomainData:values=>values.fill(155),getFloatTimeDomainData:values=>values.fill(.125)},micAnalyser:{getFloatTimeDomainData:values=>values.fill(.75)}};
  const scope={URL,location:{href:'http://127.0.0.1/',origin:'http://127.0.0.1'},document:{querySelector:()=>({content:'fixture'}),documentElement:{style:{}}},localStorage:{setItem(){}},fetch:async()=>Response.json({settings:{},profile:{}}),parent:{stonicAudio:audio}};
  scope.window=scope;vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/original-bridge.js'),'utf8'),scope);await scope.__originalBridge.ready;
  const ai=scope.__originalBridge.audioAnalyser('ai'),mic=scope.__originalBridge.audioAnalyser('mic'),bytes=new Uint8Array(256),samples=new Float32Array(512);
  ai.getByteFrequencyData(bytes);assert.equal(bytes[0],201);ai.getByteTimeDomainData(bytes);assert.equal(bytes[0],155);ai.getFloatTimeDomainData(samples);assert.equal(samples[0],.125);mic.getFloatTimeDomainData(samples);assert.equal(samples[0],0);
  audio.speaking=false;audio.listening=true;mic.getFloatTimeDomainData(samples);assert.equal(samples[0],.75);ai.getFloatTimeDomainData(samples);assert.equal(samples[0],0);
  audio.aiAnalyser=null;audio.micAnalyser=null;audio.listening=false;mic.getFloatTimeDomainData(samples);assert.equal(samples[0],0);
});
