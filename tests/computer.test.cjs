const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {createComputer}=require('../backend/computer.cjs');
test('stopping during desktop startup prevents a queued run; stale processes cannot affect a new task',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'stonic-computer-test-'));
  const executable=path.join(root,'runtime/desktop/resources/computer-runtime/venv/Scripts/python.exe');fs.mkdirSync(path.dirname(executable),{recursive:true});fs.writeFileSync(executable,'');fs.mkdirSync(path.join(root,'features/computer'),{recursive:true});fs.writeFileSync(path.join(root,'features/computer/runner.py'),'');
  const children=[];
  const computer=createComputer({root,getConfig:()=>({key:'secret-fixture',baseUrl:'http://localhost/v1',plannerModel:'planner',groundingModel:'grounder'}),spawnImpl:()=>{const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.writes=[];child.stdin.on('data',chunk=>child.writes.push(chunk.toString()));child.kill=()=>child.killed=true;child.exitCode=null;children.push(child);return child;}});
  await computer.start({confirmed:true,task:'A mock desktop task'});const old=children[0];computer.stop();old.stdout.write('{"event":"ready"}\n');assert.ok(!old.writes.some(line=>line.includes('"cmd":"run"')));assert.equal(computer.status().running,false);
  await computer.start({confirmed:true,task:'Another mock desktop task'});const current=children[1];old.stdout.write('{"event":"load_error","message":"stale error"}\n');current.stdout.write('{"event":"ready"}\n');assert.equal(computer.status().error,'');assert.ok(current.writes.some(line=>line.includes('"cmd":"run"')));
  current.stdout.write(JSON.stringify({event:'step',thought:'secret-fixture '+ 'x'.repeat(30000)})+'\n');const event=computer.status().events.at(-1);assert.ok(event.thought.startsWith('[redacted]'));assert.ok(event.thought.length<=14000);computer.close();
});
