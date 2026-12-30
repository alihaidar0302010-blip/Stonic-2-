const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {FaceLockManager,FILE_NAME}=require('../backend/facelock-manager.cjs');
const core=require('../backend/facelock-core.cjs');
test('an existing unreadable Face Lock record stays locked until secure storage recovers',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'stonic-lock-recovery-')),file=path.join(root,FILE_NAME);fs.writeFileSync(file,'unreadable-fixture');
 t.after(()=>{assert.ok(path.relative(os.tmpdir(),root).startsWith('stonic-lock-recovery-'));fs.rmSync(root,{recursive:true,force:true});});
 let unavailable=true;const template=Array(128).fill(0);template[0]=1;
 const record={version:1,enabled:true,templates:[template,template,template],pin:core.hashPin('482619'),createdAt:1,updatedAt:1,...core.CLEAN_ATTEMPTS};
 const lock=new FaceLockManager({userDataDir:root,platform:'win32',store:{encryptionAvailable:()=>true,readObject:()=>{if(unavailable)throw Error('Private storage error');return record;},writeObject:()=>assert.fail('Must not overwrite unreadable enrollment')}});
 assert.equal(lock.status().recoveryRequired,true);assert.equal(lock.isEnabled(),true);assert.equal(lock.isLocked(),true);
 for(const reply of [lock.verifyPin({pin:'482619'}),lock.enroll({}),lock.disable({})])assert.equal(reply.reason,'storage_unavailable');
 assert.equal(lock.retryRead().locked,true);unavailable=false;assert.equal(lock.retryRead().recoveryRequired,false);assert.equal(lock.isLocked(),true);
 assert.equal(lock.verifyPin({pin:'482619'}).ok,true);assert.equal(lock.isLocked(),false);
});
test('a new installation without an enrollment does not enter storage recovery',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'stonic-lock-new-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const lock=new FaceLockManager({userDataDir:root,platform:'win32',store:{encryptionAvailable:()=>true,readObject:()=>{throw Error('ENOENT');}}});
 assert.equal(lock.status().recoveryRequired,false);assert.equal(lock.isLocked(),false);assert.equal(lock.isEnabled(),false);
});
