const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const crypto=require('node:crypto');

function createComputer({root,getConfig,spawnImpl=spawn,startupTimeoutMs=120000,taskTimeoutMs=600000,stopGraceMs=5000}){
  let child=null,current=null,events=[],error='',loaded=false,startupTimer=null,taskTimer=null,stopTimer=null;
  function clearTimers(){for(const timer of [startupTimer,taskTimer,stopTimer])clearTimeout(timer);startupTimer=taskTimer=stopTimer=null;}
  function expire(owner,target,message){if(!target||child!==owner||current!==target)return;error=message;events.push({event:'task_done',id:target.id,status:'error',message});close();try{owner.kill();}catch{}}
  const resources=path.join(root,'runtime','desktop','resources');
  const bundled=path.join(resources,'computer-runtime','venv','Scripts','python.exe');
  const installed=path.join(process.env.LOCALAPPDATA||'','Programs','Stonic AI','resources','computer-runtime','venv','Scripts','python.exe');
  const python=fs.existsSync(bundled)?bundled:fs.existsSync(installed)?installed:null;
  const runner=path.join(root,'features','computer','runner.py');
  const status=()=>({available:Boolean(python&&fs.existsSync(runner)),loaded,running:Boolean(current),task:current,error,events:events.slice(-80)});
  function stop(){if(!current)return;if(current?.status==='loading'){close();return;}if(child?.stdin.writable){child.stdin.write(JSON.stringify({cmd:'stop',...(current?{id:current.id}:{})})+'\n');clearTimeout(stopTimer);const owner=child,target=current;stopTimer=setTimeout(()=>expire(owner,target,'Desktop task did not stop in time; its worker was closed.'),stopGraceMs);stopTimer.unref?.();}}
  function close(){clearTimers();const previous=child;child=null;current=null;loaded=false;if(previous){try{previous.stdin.end(JSON.stringify({cmd:'shutdown'})+'\n');}catch{}setTimeout(()=>{if(previous.exitCode===null&&!previous.killed)previous.kill();},5000).unref();}}
  async function start(input){
    if(input.confirmed!==true)throw new Error('Review and approve this desktop task first.');
    if(current)throw new Error('A desktop task is already running.');
    const config=getConfig();
    if(!config?.key)throw new Error('Desktop control needs a compatible vision API key configured in Settings → Desktop control.');
    if(!config.plannerModel||!config.groundingModel)throw new Error('Set both desktop planner and grounding models in Settings → Desktop control.');
    if(!python)throw new Error('The computer-control Python runtime is missing.');
    if(!String(input.task||'').trim())throw new Error('Enter a desktop task.');
    if(child)close();child=null;loaded=false;events=[];error='';
    if(python===bundled){
      const cfg=path.join(resources,'computer-runtime','venv','pyvenv.cfg');
      const home=path.join(resources,'hermes-runtime','python');
      if(fs.existsSync(cfg)&&fs.existsSync(path.join(home,'python.exe'))){const content=fs.readFileSync(cfg,'utf8').replace(/^home\s*=.*$/m,'home = '+home);fs.writeFileSync(cfg,content);}
    }
    const tesseract=path.join(resources,'computer-runtime','tesseract','tesseract.exe');
    const key=config.key;
    const sanitize=s=>String(s).split(key||'\0').join('[redacted]').slice(0,14000);
    const env={...process.env,PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1',STONIC_COMPUTER_API_URL:config.baseUrl,STONIC_COMPUTER_API_KEY:key,STONIC_COMPUTER_ROUTE:'byok',STONIC_COMPUTER_PLANNER_MODEL:config.plannerModel,STONIC_COMPUTER_GROUNDING_MODEL:config.groundingModel,...(fs.existsSync(tesseract)?{STONIC_COMPUTER_TESSERACT:tesseract}:{})};
    current={id:crypto.randomUUID(),task:String(input.task).slice(0,20000),status:'loading',startedAt:new Date().toISOString()};
    const target=current;
    let processChild;try{processChild=spawnImpl(python,['-B',path.join(__dirname,'computer-bootstrap.py'),runner],{cwd:path.dirname(runner),env,windowsHide:true,stdio:['pipe','pipe','pipe']});}catch(e){current=null;error=sanitize(e.message);throw e;}child=processChild;
    startupTimer=setTimeout(()=>expire(processChild,target,'Desktop runtime did not become ready in time.'),startupTimeoutMs);startupTimer.unref?.();
    processChild.stdin.on('error',e=>{if(child===processChild){error=sanitize(e.message);close();}});
    processChild.on('error',e=>{if(child===processChild){error=sanitize(e.message);close();}});
    processChild.on('exit',code=>{if(child===processChild){clearTimers();child=null;loaded=false;if(current){error=error||'Desktop runtime exited ('+code+').';current=null;}}});
    const lines=readline.createInterface({input:processChild.stdout});
    lines.on('line',line=>{if(child!==processChild)return;let event;try{event=JSON.parse(line);}catch{return;}event=JSON.parse(JSON.stringify(event,(name,value)=>typeof value==='string'?sanitize(value):value));events.push(event);if(events.length>100)events.shift();
      if(event.event==='ready'&&!loaded){clearTimeout(startupTimer);startupTimer=null;loaded=true;if(current===target){target.status='running';taskTimer=setTimeout(()=>expire(processChild,target,'Desktop task exceeded its execution time limit.'),taskTimeoutMs);taskTimer.unref?.();processChild.stdin.write(JSON.stringify({cmd:'run',id:target.id,task:target.task,max_steps:Math.max(1,Math.min(50,Number(input.maxSteps)||20)),overlay:true})+'\n');}}
      if(event.event==='load_error'){error=event.message||'Desktop runtime could not load.';close();}
      if(event.event==='task_done'&&event.id===target.id){target.status=event.status;target.result=event;clearTimers();current=null;}
    });
    processChild.stderr.on('data',chunk=>{if(child!==processChild)return;const value=sanitize(chunk.toString());if(/error|failed|exception/i.test(value))error=value.slice(-1200);});
    return {task:target};
  }
  return{status,start,stop,close};
}
module.exports={createComputer};
