const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),fsp=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {createProviderSecrets}=require('../backend/provider-secrets.cjs');

async function fixture(t){const dataDir=await fsp.mkdtemp(path.join(os.tmpdir(),'stonic-provider-secrets-'));t.after(()=>fsp.rm(dataDir,{recursive:true,force:true}));let reads=0,writes=0;
 const store={encryptionAvailable:()=>true,readObject(file){reads++;return JSON.parse(Buffer.from(fs.readFileSync(file,'utf8'),'base64').toString('utf8'));},writeObject(file,value){writes++;fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,Buffer.from(JSON.stringify(value)).toString('base64'));}};
 return{dataDir,store,file:path.join(dataDir,'provider-secrets.enc'),get reads(){return reads;},get writes(){return writes;}};
}

test('encrypted provider selections restore across instances while status exposes no secrets',async t=>{
 const f=await fixture(t),vault=createProviderSecrets(f),gemini='fixture-gemini-private',elevenlabs='fixture-elevenlabs-private',voice='fixture-voice-private',chat='fixture-chat-private',computer='fixture-computer-private';
 assert.equal(vault.get('gemini'),null);assert.equal(f.reads,0);
 vault.set('gemini',gemini);vault.set('elevenlabs',elevenlabs);vault.set('voice',{gemini:voice,geminiBackup:'fixture-backup',cloud:'do-not-save',stonic:'ephemeral-do-not-save'});vault.set('chat',{key:chat,baseUrl:'https://compatible.example/v1',extra:'discard'});vault.set('computer',{key:computer,extra:'discard'});
 for(const key of [gemini,elevenlabs,voice,chat,computer])assert.ok(!fs.readFileSync(f.file,'utf8').includes(key));
 const status=vault.status();assert.equal(status.available,true);assert.equal(status.readable,true);assert.deepEqual(status.saved,{gemini:true,elevenlabs:true,voice:true,chat:true,computer:true});assert.ok(!JSON.stringify(status).includes('fixture-'));
 const restored=createProviderSecrets(f);assert.equal(f.reads,1);assert.equal(restored.get('gemini'),gemini);assert.equal(restored.get('elevenlabs'),elevenlabs);assert.deepEqual(restored.get('voice'),{gemini:voice,gemini_backup:'fixture-backup'});assert.deepEqual(restored.get('chat'),{baseUrl:'https://compatible.example/v1',key:chat});assert.deepEqual(restored.get('computer'),{key:computer});
});

test('key changes and removal persist once and returned objects cannot mutate the vault',async t=>{
 const f=await fixture(t),vault=createProviderSecrets(f);vault.set('voice',{gemini:'fixture-key',anthropic:'fixture-anthropic'});assert.equal(f.writes,1);vault.set('voice',{anthropic:'fixture-anthropic',gemini:'fixture-key'});assert.equal(f.writes,1);
 const value=vault.get('voice');value.gemini='outside-change';const all=vault.read();delete all.voice;assert.equal(vault.get('voice').gemini,'fixture-key');
 assert.equal(vault.remove('voice'),true);assert.equal(f.writes,2);assert.equal(vault.remove('voice'),false);assert.equal(f.writes,2);assert.equal(createProviderSecrets(f).get('voice'),null);
 vault.set('voice',{gemini:'fixture-key'});vault.set('voice',{});assert.equal(vault.get('voice'),null);assert.equal(createProviderSecrets(f).get('voice'),null);
});

test('unreadable ciphertext is preserved and cannot be overwritten by a new key or removal',async t=>{
 const f=await fixture(t);fs.writeFileSync(f.file,'original-encrypted-ciphertext');f.store.readObject=()=>{throw Error('Cannot decrypt fixture-user-secret');};const vault=createProviderSecrets(f);
 assert.equal(vault.get('gemini'),null);assert.deepEqual(vault.read(),{});assert.equal(vault.status().error.code,'credential_storage_read_failed');assert.equal(vault.status().readable,false);
 assert.throws(()=>vault.set('gemini','replacement-secret'),{code:'credential_storage_read_failed'});assert.throws(()=>vault.remove('gemini'),{code:'credential_storage_read_failed'});assert.equal(fs.readFileSync(f.file,'utf8'),'original-encrypted-ciphertext');assert.equal(f.writes,0);assert.ok(!JSON.stringify(vault.status()).includes('fixture-user-secret'));
});

test('unavailable encryption never falls back to plaintext storage',async t=>{
 const f=await fixture(t);f.store.encryptionAvailable=()=>false;const vault=createProviderSecrets(f);assert.equal(vault.get('gemini'),null);assert.equal(vault.status().available,false);assert.throws(()=>vault.set('gemini','fixture-secret'),{code:'credential_storage_unavailable'});assert.equal(fs.existsSync(f.file),false);assert.equal(f.writes,0);
});

test('failed secure writes retain the old in-memory key and return a redacted storage error',async t=>{
 const f=await fixture(t),vault=createProviderSecrets(f);vault.set('gemini','fixture-old');const original=fs.readFileSync(f.file,'utf8'),writer=f.store.writeObject;f.store.writeObject=()=>{throw Error('fixture-new-secret');};
 assert.throws(()=>vault.set('gemini','fixture-new-secret'),error=>error.code==='credential_storage_write_failed'&&!error.message.includes('fixture-new-secret'));assert.equal(vault.get('gemini'),'fixture-old');assert.equal(fs.readFileSync(f.file,'utf8'),original);assert.equal(vault.status().error.code,'credential_storage_write_failed');f.store.writeObject=writer;vault.set('gemini','fixture-new-secret');assert.equal(vault.status().error,null);assert.equal(vault.get('gemini'),'fixture-new-secret');
});

test('unknown stored fields are dropped, invalid input cannot alter existing credentials, malformed files stay locked',async t=>{
 const f=await fixture(t);f.store.writeObject(f.file,{version:1,slots:{gemini:'fixture-valid',unknown:'discard-me',voice:{gemini:'fixture-voice',cloud:'discard-me'},chat:{key:'bad\nkey',baseUrl:'https://compatible.example'}}});const vault=createProviderSecrets(f);assert.deepEqual(vault.read(),{gemini:'fixture-valid',voice:{gemini:'fixture-voice'}});
 for(const [slot,value]of [['unknown','fixture'],['gemini','bad\nkey'],['gemini',''],['voice',[]],['chat',{key:'fixture',baseUrl:'file:///C:/keys'}],['chat',{key:'fixture',baseUrl:'https://user:password@example.com'}],['computer',{key:123}]])assert.throws(()=>vault.set(slot,value));assert.equal(vault.get('gemini'),'fixture-valid');assert.throws(()=>vault.get('__proto__'),{code:'invalid_credential_slot'});
 f.store.writeObject(f.file,{version:9,slots:{gemini:'unknown-version-secret'}});const locked=createProviderSecrets(f);assert.equal(locked.status().error.code,'credential_storage_read_failed');assert.throws(()=>locked.set('gemini','replacement'),{code:'credential_storage_read_failed'});
});
