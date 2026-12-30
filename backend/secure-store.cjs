const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
// DPAPI runs under the current Windows account. Secrets travel through stdin,
// never command arguments, the page, logs, or the workspace export.
function transform(value,decrypt=false){
  if(process.platform!=='win32')throw new Error('Windows secure storage is unavailable.');
  const script='Add-Type -AssemblyName System.Security; $v=[Console]::In.ReadToEnd(); '+(decrypt?'$b=[Convert]::FromBase64String($v); [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))':'$b=[Text.Encoding]::UTF8.GetBytes($v); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))');
  const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{input:value,encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:2000000});
  if(r.status!==0||r.error)throw new Error('Windows could not access secure storage.');
  return r.stdout.trim();
}
module.exports={encryptionAvailable:()=>process.platform==='win32',readObject(file){if(!fs.existsSync(file))return null;return JSON.parse(transform(fs.readFileSync(file,'utf8'),true));},writeObject(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',transform(JSON.stringify(value)),{mode:0o600});fs.renameSync(file+'.tmp',file);}};
