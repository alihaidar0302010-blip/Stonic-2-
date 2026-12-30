'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {createOfflineSpeech}=require('../backend/offline-speech.cjs'),{createImageText}=require('../backend/image-text.cjs');
(async()=>{
 const root=path.resolve(__dirname,'..'),dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'stonic-local-acceptance-'));let recognizer='whisper';const speech=createOfflineSpeech({root,dataDir,getSettings:()=>({offlineRecognizer:recognizer,offlineLanguage:'en'})}),images=createImageText({root,dataDir});
 const report={at:new Date().toISOString(),profile:'Isolated synthetic speech/image fixtures; no microphone, playback or provider keys',checks:[]};
 try{
  const status=await speech.check();assert.equal(status.ready,true);assert.ok(status.whisper.installed);report.checks.push({name:'installed offline speech requirements',passed:true,voices:status.voices.map(v=>({label:v.label,language:v.language}))});
  const spoken=await speech.speak({text:'Open YouTube. Read the project notes.'});assert.ok(Buffer.from(spoken.audio,'base64').length>10000);report.checks.push({name:'Windows local synthesis produces actual WAV audio',passed:true,ms:spoken.ms});
  const whisper=await speech.transcribe({audio:spoken.audio,mime:spoken.mime,language:'en'});assert.match(whisper.text,/You\s*Tube/i);assert.match(whisper.text,/notes/i);report.checks.push({name:'Whisper CPU transcribes generated English fixture',passed:true,ms:whisper.ms,confidence:whisper.confidence,text:whisper.text});
  recognizer='vosk';const lighter=await speech.transcribe({audio:spoken.audio,mime:spoken.mime});assert.match(lighter.text,/you\s*tube/i);report.checks.push({name:'existing Vosk fallback transcribes the same fixture',passed:true,ms:lighter.ms,confidence:lighter.confidence});
  const file=path.join(dataDir,'ocr-fixture.png'),powershell=path.join(process.env.SYSTEMROOT,'System32/WindowsPowerShell/v1.0/powershell.exe');
  const code="Add-Type -AssemblyName System.Drawing; $image=New-Object Drawing.Bitmap(720,170); $g=[Drawing.Graphics]::FromImage($image); $g.Clear([Drawing.Color]::White); $font=New-Object Drawing.Font('Arial',32); $g.DrawString('STONIC BLUE42',$font,[Drawing.Brushes]::Black,20,45); $image.Save($env:STONIC_OCR_FIXTURE,[Drawing.Imaging.ImageFormat]::Png); $font.Dispose(); $g.Dispose(); $image.Dispose()";
  execFileSync(powershell,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{windowsHide:true,env:{SYSTEMROOT:process.env.SYSTEMROOT,STONIC_OCR_FIXTURE:file},stdio:'pipe',timeout:20000});
  const checked=await images.check();assert.equal(checked.verified,true);const read=await images.read('data:image/png;base64,'+(await fs.readFile(file)).toString('base64'));assert.match(read.text,/BLUE\s*42/i);report.checks.push({name:'Windows local OCR reads the synthetic screenshot',passed:true,text:read.text,language:read.language});
  report.passed=true;await fs.mkdir(path.join(root,'data/validation'),{recursive:true});await fs.writeFile(path.join(root,'data/validation/complete-local-speech-image-20261113.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{speech.close();images.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
