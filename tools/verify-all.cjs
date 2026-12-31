// One local validation entry point. Tests use fixtures, never owner provider keys.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
function run(label,command,args,cwd=root){console.log('Checking '+label);const result=spawnSync(command,args,{cwd,stdio:'inherit',windowsHide:true,timeout:1200000,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status||1);}
run('JavaScript syntax',process.execPath,['tools/check.cjs']);
run('Stonic regressions',process.execPath,['--test','--test-concurrency=1','--test-timeout=90000','tests/*.test.cjs']);
run('settings, lock and media workflows',process.execPath,['tests/audit-workflows.browser.cjs']);
run('settings save, root Review and revision Preview',process.execPath,['tests/settings-connection.browser.cjs']);
run('complete settings, recovery and synthetic offline call',process.execPath,['tests/complete-workflows.browser.cjs']);
run('voice review workflow',process.execPath,['tests/voice-review.browser.cjs']);
run('restored UI workflows',process.execPath,['tests/restoration-ui.browser.cjs']);
const python=path.join(root,'runtime/desktop/resources/hermes-runtime/python/python.exe');
if(!fs.existsSync(python))throw Error('The bundled Python runtime is required for voice regression checks.');
for(const file of ['voice-interruption','voice-remote','voice-read-aloud','voice-tts-pipeline','voice-tts-retry','clap-detector'])run(file,python,['-B','tests/'+file+'.test.py']);
run('actual local speech, transcription and OCR fixtures',process.execPath,['tools/complete-local-smoke.cjs']);
console.log('All local validation gates passed. Physical microphone, phone and provider acceptance remain separate.');
