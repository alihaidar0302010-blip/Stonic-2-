const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {emptyTerminal,repairLegacyRun}=require('../backend/hermes-result.cjs');
test('Hermes runtime completion flags distinguish useful output from failure sentinels',()=>{
 const root=path.resolve(__dirname,'..'),python=path.join(root,'runtime/desktop/resources/hermes-runtime/python/python.exe');
 const inputs=[
  {final_response:'The script printed an error, which I fixed.',completed:true,failed:false,turn_exit_reason:'text_response(finish_reason=stop)'},
  {final_response:'⚠️ No reply: the model returned empty content after retries and any fallback providers.',completed:true,failed:false,turn_exit_reason:'empty_response_exhausted'},
  {final_response:'A partial summary',completed:false,turn_exit_reason:'max_iterations_reached(16/16)'},
  {final_response:'A partial summary',completed:true,partial:true},
  {final_response:'A prior answer',interrupted:true},
  {final_response:'(empty)'},
  {final_response:'',completed:true},
  null,
 ];
 const script="import sys,json,runpy\noriginal=sys.stdout\nworker=runpy.run_path(sys.argv[1],run_name='fixture')\nsys.stdout=original\nprint(json.dumps([worker['completion_event'](value) for value in json.load(sys.stdin)]))";
 const result=spawnSync(python,['-B','-c',script,path.join(root,'backend/hermes-task-worker.py')],{input:JSON.stringify(inputs),encoding:'utf8',windowsHide:true,timeout:10000});
 assert.equal(result.status,0,result.stderr);const events=JSON.parse(result.stdout);assert.equal(events[0].type,'complete');assert.equal(events[0].text,inputs[0].final_response);
 for(const event of events.slice(1))assert.equal(event.type,'error');assert.equal(events[1].code,'hermes_empty_response');
});
test('legacy false-success records are corrected without losing their result or prior status',()=>{
 const text='⚠️ No reply: the model returned empty content after retries and any fallback providers.';
 const run={engine:'hermes',status:'done',result:text};assert.equal(repairLegacyRun(run),true);assert.equal(run.status,'error');assert.equal(run.errorCode,'hermes_empty_response');assert.equal(run.result,text);assert.equal(run.statusRepair.previousStatus,'done');assert.equal(repairLegacyRun(run),false);
 assert.equal(repairLegacyRun({engine:'hermes',status:'done',result:'The word error means a failure.'}),false);
 assert.equal(emptyTerminal('A normal explanation of empty content'),false);
 assert.equal(repairLegacyRun({engine:'stonic',status:'done',result:''}),false);
});
