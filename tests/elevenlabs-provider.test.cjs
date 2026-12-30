const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createElevenLabsProvider,DEFAULT_VOICE}=require('../backend/elevenlabs-provider.cjs');

test('ElevenLabs streams speech using its independent saved key and returns playable MP3',async()=>{
  let captured;
  const provider=createElevenLabsProvider({fetchImpl:async(url,options)=>{
    captured={url,options};
    return new Response(new Uint8Array([0x49,0x44,0x33,1,2,3]),{status:200,headers:{'content-type':'audio/mpeg'}});
  }});
  provider.configure({apiKey:'fixture-elevenlabs-private',voiceId:DEFAULT_VOICE,model:'eleven_flash_v2_5'});
  assert.deepEqual(provider.status(),{configured:true,voiceId:DEFAULT_VOICE,model:'eleven_flash_v2_5',enabled:false});
  const result=await provider.speak({text:'A short reply.'});
  assert.equal(captured.options.method,'POST');assert.equal(captured.options.headers['xi-api-key'],'fixture-elevenlabs-private');
  assert.match(captured.url,/output_format=mp3_44100_128/);assert.equal(JSON.parse(captured.options.body).model_id,'eleven_flash_v2_5');
  assert.equal(result.mime,'audio/mpeg');assert.deepEqual(Buffer.from(result.audio,'base64'),Buffer.from([0x49,0x44,0x33,1,2,3]));
});

test('ElevenLabs errors are actionable and never expose the credential',async()=>{
  const provider=createElevenLabsProvider({fetchImpl:async()=>new Response('private upstream message',{status:401})});
  provider.configure({apiKey:'fixture-elevenlabs-private'});
  await assert.rejects(provider.speak({text:'Hello'}),error=>error.code==='elevenlabs_auth_failed'&&!error.message.includes('fixture-elevenlabs-private'));
});

test('ElevenLabs requires a key, validates voice configuration and bounds text size',async()=>{
  const provider=createElevenLabsProvider({fetchImpl:async()=>{throw Error('must not fetch');}});
  await assert.rejects(provider.speak({text:'Hello'}),{code:'elevenlabs_setup_required'});
  assert.throws(()=>provider.configure({apiKey:'valid-key',voiceId:'bad voice'}),{code:'invalid_elevenlabs_voice'});
  assert.throws(()=>provider.configure({model:'unsupported'}),{code:'invalid_elevenlabs_model'});
  provider.configure({apiKey:'valid-key'});
  await assert.rejects(provider.speak({text:'x'.repeat(4097)}),{code:'invalid_elevenlabs_text'});
});

test('ElevenLabs catalog validates the saved key and returns selectable account voices',async()=>{
  let captured;
  const provider=createElevenLabsProvider({fetchImpl:async(url,options)=>{captured={url,options};return Response.json({voices:[{voice_id:'voice_123',name:'Studio Voice',category:'professional'},{voice_id:'invalid id',name:'Bad'}]});}});
  provider.configure({apiKey:'fixture-private-key'});
  const result=await provider.catalog();
  assert.equal(captured.url,'https://api.elevenlabs.io/v1/voices');
  assert.equal(captured.options.headers['xi-api-key'],'fixture-private-key');
  assert.deepEqual(result.voices,[{id:'voice_123',name:'Studio Voice',category:'professional'}]);
  assert.ok(result.models.includes('eleven_flash_v2_5'));
});

test('ElevenLabs catalog reports invalid saved credentials without exposing them',async()=>{
  const provider=createElevenLabsProvider({fetchImpl:async()=>new Response('private error',{status:401})});
  provider.configure({apiKey:'fixture-private-key'});
  await assert.rejects(provider.catalog(),error=>error.code==='elevenlabs_auth_failed'&&!error.message.includes('fixture-private-key'));
});

test('ElevenLabs cancellation is honored while reading the speech stream',async()=>{
  const provider=createElevenLabsProvider({fetchImpl:async()=>new Response(new ReadableStream({start(){}}))});
  provider.configure({apiKey:'fixture-key'});const controller=new AbortController();const pending=provider.speak({text:'Stop me',signal:controller.signal});await new Promise(resolve=>setImmediate(resolve));controller.abort();
  await assert.rejects(pending,{code:'elevenlabs_cancelled'});
});
