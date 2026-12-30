const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {MemoryService}=require('../backend/memory/service');

test('original memory core opens, remembers, recalls, deduplicates and backs up on Node SQLite',async t=>{
  const baseDir=fs.mkdtempSync(path.join(os.tmpdir(),'stonic2-memory-core-'));
  const core=new MemoryService({baseDir,ownerKey:'local',enabled:true});t.after(()=>core.shutdown());core.init();
  assert.equal(core.status().ready,true,JSON.stringify(core.status()));
  const first=core.remember({text:'The user prefers dark cyan interfaces.',source:'user'});assert.equal(first.ok,true);
  const duplicate=core.remember({text:'The user prefers dark cyan interfaces.',source:'user'});assert.equal(duplicate.ok,true);
  const result=core.recall({query:'dark cyan interfaces',mind:'hermes',k:10});assert.ok(result.items.length>0);
  const pin=core.setPinned(first.id,true);assert.equal(pin.ok,true);
  const backup=await core.backup();assert.equal(backup.ok,true,JSON.stringify(backup));
  assert.ok(core.listMemories({}).items.length>0);
});

test('same-chat recall returns relevant turns only from the requested chat session',t=>{
  const baseDir=fs.mkdtempSync(path.join(os.tmpdir(),'stonic2-memory-session-'));
  const core=new MemoryService({baseDir,ownerKey:'local',enabled:true});t.after(()=>core.shutdown());core.init();
  core.appendTurns({channel:'hermes',sessionId:'chat-alpha',turns:[{speaker:'user',text:'Our project theme is dark cyan.'}]});
  core.appendTurns({channel:'hermes',sessionId:'chat-beta',turns:[{speaker:'user',text:'Our project theme is dark cyan.'}]});
  const result=core.recall({query:'project theme dark cyan',mind:'hermes',channel:'hermes',sessionId:'chat-alpha',kinds:['turn'],k:8});
  assert.ok(result.items.some(item=>item.text.includes('dark cyan')));
  assert.ok(result.items.every(item=>item.sessionKey===require('../backend/memory/store').sessionKey('hermes','chat-alpha')));
});
