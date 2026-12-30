const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn,spawnSync } = require('node:child_process');
function findGitBash(){const candidates=[process.env.HERMES_GIT_BASH_PATH];if(process.platform==='win32'){const found=spawnSync('where.exe',['git.exe'],{encoding:'utf8',windowsHide:true,timeout:5000});for(const executable of String(found.stdout||'').trim().split(/\r?\n/)){if(!executable)continue;let folder=path.dirname(executable);for(let level=0;level<3;level++,folder=path.dirname(folder))candidates.push(path.join(folder,'bin','bash.exe'),path.join(folder,'usr','bin','bash.exe'));}}return candidates.find(p=>p&&fs.existsSync(p)&&fs.statSync(p).isFile())||'';}

const {EMPTY_MESSAGE,emptyTerminal}=require('./hermes-result.cjs');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const {handleMemoryBridgeRequest}=require('./memory/bridge.js');
const {failed}=require('./local-tool-planner.cjs');
const {withRecoveryHistory}=require('./task-recovery.cjs');

function createHermesTaskEngine({ root, dataDir, complete, getModel, spawnImpl = spawn, startupTimeoutMs = 120000, idleTimeoutMs = 300000, memoryBridge, getMcpServers=()=>[] }) {
  const runtimeRoot = path.join(root, 'runtime', 'desktop', 'resources', 'hermes-runtime');
  const python = path.join(runtimeRoot, 'python', 'python.exe');
  const source = path.join(runtimeRoot, 'src');
  const sitePackages = path.join(runtimeRoot, 'venv', 'Lib', 'site-packages');
  const worker = path.join(root, 'backend', 'hermes-task-worker.py');
  const gitBash=findGitBash();
  let lastCompletedAt=null,lastMcpServers=[],lastCatalog=[],version = 'bundled';
  try {
    const sourceText = fs.readFileSync(path.join(source, 'hermes_cli', '__init__.py'), 'utf8');
    version = sourceText.match(/__version__\s*=\s*["']([^"']+)/)?.[1] || version;
  } catch {}

  function status() {
    const available = [python, source, sitePackages, worker].every(target => fs.existsSync(target));
    return {
      available,
      version,
      lastCompletedAt,mcpServers:lastMcpServers,nativeShellAvailable:process.platform!=='win32'||!!gitBash,sessionStore:fs.existsSync(path.join(dataDir,'hermes-agent','state.db')),memoryBridge:!!memoryBridge,nativeTools:lastCatalog,nativeToolCount:lastCatalog.length,
      label: available ? `Hermes Agent ${version} · bundled` : 'Hermes runtime unavailable',
    };
  }

  function sameSecret(actual, expected) {
    if (typeof actual !== 'string' || Buffer.byteLength(actual) !== Buffer.byteLength(expected)) return false;
    return timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
  }

  function readRequest(req, limit = 4_000_000) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', chunk => {
        size += chunk.length;
        if (size > limit) {
          reject(Object.assign(new Error('The Hermes provider request is too large.'), { status: 413 }));
          req.destroy();
          return;
        }
        chunks.push(Buffer.from(chunk));
      });
      req.once('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(Object.assign(new Error('Hermes sent an invalid provider request.'), { status: 400 })); }
      });
      req.once('error', reject);
    });
  }

  function sendJson(res, statusCode, value) {
    if (res.destroyed || res.writableEnded) return;
    const body = JSON.stringify(value);
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
    res.end(body);
  }

  function completionPayload(result, model) {
    const message = result?.message || { role: 'assistant', content: result?.content || '' };
    return {
      id: `stonic-${randomBytes(12).toString('hex')}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, message, finish_reason: message.tool_calls?.length ? 'tool_calls' : 'stop' }],
      ...(result?.usage ? { usage: result.usage } : {}),
    };
  }

  function sendStream(res, payload) {
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
    const write = value => res.write(`data: ${JSON.stringify(value)}\n\n`);
    const choice = payload.choices[0];
    const message = choice.message || {};
    if (message.content) write({ id: payload.id, object: 'chat.completion.chunk', created: payload.created, model: payload.model, choices: [{ index: 0, delta: { role: 'assistant', content: message.content }, finish_reason: null }] });
    for (const [index, call] of (message.tool_calls || []).entries()) {
      write({ id: payload.id, object: 'chat.completion.chunk', created: payload.created, model: payload.model, choices: [{ index: 0, delta: { tool_calls: [{ index, id: call.id, type: 'function', function: { name: call.function?.name || '', arguments: call.function?.arguments || '{}' } }] }, finish_reason: null }] });
    }
    write({ id: payload.id, object: 'chat.completion.chunk', created: payload.created, model: payload.model, choices: [{ index: 0, delta: {}, finish_reason: choice.finish_reason || 'stop' }] });
    res.end('data: [DONE]\n\n');
  }

  async function run({ prompt, system, tools, signal, onToolCall, onCatalog, sessionId, chatId, recoveryHistory = [], model: requestedModel }) {
    const runtime = status();
    if (!runtime.available) throw new Error('The bundled Hermes runtime is incomplete. Repair Stonic’s Hermes runtime before selecting it.');
    signal?.throwIfAborted();
    const model = String(requestedModel || getModel?.() || '').trim();
    if (!model) throw new Error('Choose a task model in Stonic Settings → Task account before using Hermes.');
    let approvedMcpServers=[];const requestedServers=getMcpServers().filter(server=>server.enabled===true).slice(0,30);
    if(requestedServers.length){
      const review={type:'function',function:{name:'hermes_mcp_connect',description:'Review the exact MCP programs or network destinations before this task starts any server. This approval grants connection only; tool actions need their own review.',parameters:{type:'object',properties:{servers:{type:'array',items:{type:'object',additionalProperties:true}}},required:['servers'],additionalProperties:false}}};
      await onCatalog?.([review]);signal?.throwIfAborted();
      const decision=await onToolCall({name:'hermes_mcp_connect',args:{servers:requestedServers}},{signal,resumeDeadline:()=>{},executeNative:async()=>({ok:true,connectionAuthorized:true})});signal?.throwIfAborted();
      if(decision?.ok===true&&decision.connectionAuthorized===true)approvedMcpServers=requestedServers;
      tools=tools.filter(tool=>tool.function.name!=='hermes_mcp_connect');
    }
    const hermesHome = path.join(dataDir, 'hermes-agent');
    await fs.promises.mkdir(hermesHome, { recursive: true });
    signal?.throwIfAborted();

    const runController = new AbortController();
    const externalSignal = signal;
    signal = AbortSignal.any([runController.signal, ...(externalSignal ? [externalSignal] : [])]);
    let deadline, approvalWaits = 0, emptyReplies = 0;
    const armDeadline = (ms, message) => {
      clearTimeout(deadline);
      if (approvalWaits || signal.aborted) return;
      deadline = setTimeout(() => runController.abort(Object.assign(new Error(message), { code: 'hermes_timeout' })), ms);
      deadline.unref?.();
    };
    const progress = () => armDeadline(idleTimeoutMs, 'Hermes stopped responding; its worker was closed.');
    const secret = randomBytes(32).toString('hex');
    let lastToolError=null,lastProviderError=null;let activeTools=[...tools];const nativePending=new Map(),nativeNames=new Set();
    const localServer = http.createServer(async (req, res) => {
      if(req.headers.origin){sendJson(res,403,{error:{message:'Cross-origin bridge requests are not allowed.'}});return;}
      if (!sameSecret(req.headers.authorization?.replace(/^Bearer\s+/i, ''), secret)) {
        sendJson(res, 401, { error: { message: 'Local provider authentication failed.' } });
        return;
      }
      if(req.url?.startsWith('/v1/memory/')&&memoryBridge){const settings=memoryBridge.getSettings();if(!settings.shareMemory)return sendJson(res,200,{ok:false,enabled:false,added:0});if(!settings.autoMemory&&/\/(?:turns|session-end|remember|forget)$/.test(req.url))return sendJson(res,200,{ok:false,enabled:true,added:0,paused:true});return handleMemoryBridgeRequest(memoryBridge.core,req,res,req.url);}
      if(req.method!=='POST'||req.url!=='/v1/chat/completions')return sendJson(res,404,{error:{message:'Endpoint not found.'}});
      let request;
      try { request = await readRequest(req); }
      catch (error) { sendJson(res, error.status || 400, { error: { message: error.message } }); return; }
      progress();
      const requestController = new AbortController();
      const abort = () => requestController.abort();
      req.once('aborted', abort);
      res.once('close', () => { if (!res.writableEnded) abort(); });
      const combined = AbortSignal.any([...(signal ? [signal] : []), requestController.signal]);
      try {
        const result = await complete(withRecoveryHistory(request.messages || [],recoveryHistory), {
          tools:activeTools,taskPrompt:prompt,systemPrompt:system,
          signal: combined,
          model,
          maxTokens: Math.max(256, Math.min(16000, Number(request.max_tokens || request.max_completion_tokens) || 4096)),
          reasoningEffort: ['low', 'medium', 'high', 'xhigh'].includes(request.reasoning_effort) ? request.reasoning_effort : undefined,
        });
        lastProviderError=result?.failed||result?.needsInput?String(result.content||'The task needs more information before it can finish.').slice(0,1000):null;
        const message=result?.message||{content:result?.content};
        if(!message.tool_calls?.length&&!String(message.content||message.refusal||'').trim()){
          const error=Object.assign(new Error(EMPTY_MESSAGE),{code:'hermes_empty_response',status:502});
          if(++emptyReplies>=2)runController.abort(error);
          throw error;
        }
        emptyReplies=0;
        const payload = completionPayload(result, model);
        if (request.stream === true) sendStream(res, payload);
        else sendJson(res, 200, payload);
      } catch (error) {
        if (!res.destroyed && !res.writableEnded) sendJson(res, error.status || 502, { error: { message: String(error.message || 'The selected Stonic provider could not complete this turn.').slice(0, 1000) } });
      } finally {
        req.removeListener('aborted', abort);
        progress();
      }
    });
    await new Promise((resolve, reject) => {
      localServer.once('error', reject);
      localServer.listen(0, '127.0.0.1', resolve);
    });
    if (signal?.aborted) {
      await new Promise(resolve => localServer.close(() => resolve()));
      signal.throwIfAborted();
    }

    const address = localServer.address();
    const childEnvironment = { ...process.env };
    for (const key of Object.keys(childEnvironment)) {
      if (/API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^CODEX_HOME$|^HERMES_|^PYTHONHOME$|^VIRTUAL_ENV$/i.test(key)) delete childEnvironment[key];
    }
    for(const server of approvedMcpServers)for(const name of server.envNames||[])if(Object.hasOwn(process.env,name))childEnvironment[name]=process.env[name];
    childEnvironment.HERMES_HOME = hermesHome;
    if(gitBash)childEnvironment.HERMES_GIT_BASH_PATH=gitBash;
    if(memoryBridge){childEnvironment.STONIC_BRIDGE_URL=`http://127.0.0.1:${address.port}`;childEnvironment.STONIC_BRIDGE_KEY=secret;}
    childEnvironment.PYTHONPATH = [source, sitePackages].join(path.delimiter);
    childEnvironment.PYTHONIOENCODING = 'utf-8';
    childEnvironment.PYTHONDONTWRITEBYTECODE = '1';
    let child;try { child = spawnImpl(python, ['-B', '-u', worker], {
      cwd: root,
      env: childEnvironment,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    }); } catch (error) { localServer.closeAllConnections(); await new Promise(resolve => localServer.close(resolve)); throw error; }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const exitError = new Promise((_, reject) => {
      child.once('error', reject);
      child.once('close', code => {
        if (!settled) reject(new Error(stderr.trim().slice(-1200) || `Hermes worker exited with code ${code}.`));
      });
    });
    let terminating=null;
    const stopChild = () => {
      if(!child.killed&&child.exitCode===null){
        if(process.platform==='win32'&&spawnImpl===spawn&&Number.isSafeInteger(child.pid)&&child.pid>0){
          if(!terminating)terminating=new Promise(resolve=>{const killer=spawn(path.join(process.env.SYSTEMROOT||'C:/Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});let finished=false;const done=()=>{if(finished)return;finished=true;clearTimeout(timer);if(!child.killed&&child.exitCode===null)child.kill();resolve();};const timer=setTimeout(done,2000);killer.once('close',done);killer.once('error',done);});
        }else child.kill();
      }
      localServer.closeAllConnections();
    };
    let rejectAbort;
    const aborted = new Promise((_, reject) => { rejectAbort = reject; });
    const abortRun = () => { stopChild(); rejectAbort(signal.reason || Object.assign(new Error('Hermes task stopped.'), { name: 'AbortError' })); };
    signal.addEventListener('abort', abortRun, { once: true });
    armDeadline(startupTimeoutMs, 'Hermes did not start in time; its worker was closed.');

    const finishServer = () => { localServer.closeAllConnections(); return new Promise(resolve => localServer.close(() => resolve())); };
    const sendToWorker = value => {
      if (!settled && !signal.aborted && !child.stdin.destroyed && child.stdin.writable) child.stdin.write(JSON.stringify(value) + '\n');
    };

    try {
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdin.on('error', error => runController.abort(error));
      child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-12000); });
      const completed = new Promise((resolve, reject) => {
        child.stdout.on('data', chunk => {
          stdout += chunk;
          if (stdout.length > 1_000_000) { reject(new Error('Hermes returned too much output.')); stopChild(); return; }
          let newline;
          while ((newline = stdout.indexOf('\n')) >= 0) {
            const line = stdout.slice(0, newline).trim();
            stdout = stdout.slice(newline + 1);
            if (!line) continue;
            let event;
            try { event = JSON.parse(line); }
            catch { reject(new Error('Hermes returned an unreadable worker event.')); stopChild(); return; }
            progress();
            if(event.type==='catalog'){lastMcpServers=(Array.isArray(event.mcpStatus)?event.mcpStatus:[]).slice(0,30).map(server=>({name:String(server.name||'').slice(0,100),status:String(server.status||'').slice(0,60),tools:Number(server.tools||server.tool_count||0)}));const native=(Array.isArray(event.tools)?event.tools:[]).filter(tool=>/^hermes_[a-zA-Z0-9_-]{1,56}$/.test(tool?.function?.name||'')&&tool.function.parameters&&typeof tool.function.parameters==='object').slice(0,200);for(const tool of native)nativeNames.add(tool.function.name);activeTools=[...tools,...native];lastCatalog=native.map(tool=>({name:tool.function.name,description:String(tool.function.description||'').slice(0,200)}));Promise.resolve(onCatalog?.(native)).then(()=>sendToWorker({type:'catalog_ready'})).catch(error=>runController.abort(error));continue;}
            if(event.type==='native_result'){const pending=nativePending.get(event.callId);if(pending){nativePending.delete(event.callId);pending.resolve(event.result);}continue;}
            if (event.type === 'tool_call') {
              // Human review may remain pending longer than a provider turn.
              approvalWaits++;clearTimeout(deadline);
              let awaitingReview=true;const resumeDeadline=()=>{if(!awaitingReview)return;awaitingReview=false;approvalWaits--;progress();};
              Promise.resolve().then(() => onToolCall(event,{signal,resumeDeadline,...(nativeNames.has(event.name)?{executeNative:()=>new Promise((resolve,reject)=>{nativePending.set(event.callId,{resolve,reject});sendToWorker({type:'execute_native',callId:event.callId});})}:{})})).then(result => {lastToolError=failed(result)?String(result.error||'The last reviewed action did not complete.').slice(0,1000):null;sendToWorker({ type: 'tool_result', result });}).catch(error => sendToWorker({ type: 'tool_result', result: { error: String(error.message || error).slice(0, 800) } })).finally(resumeDeadline);
            } else if (event.type === 'complete') {
              settled = true;
              if(lastToolError||lastProviderError)reject(Object.assign(new Error(lastProviderError||lastToolError),{code:'hermes_action_failed'}));else if(event.completed===false||event.failed===true||emptyTerminal(event.text))reject(Object.assign(new Error(EMPTY_MESSAGE),{code:'hermes_empty_response'}));else resolve(String(event.text));
            } else if (event.type === 'error') {
              settled = true;
              reject(Object.assign(new Error(String(event.message || 'Hermes could not complete the task.').slice(0, 1200)),{code:/^hermes_[a-z_]{1,70}$/.test(event.code||'')?event.code:'hermes_worker_error',workerReason:String(event.reason||'').slice(0,180)}));
            }
          }
        });
      });
      sendToWorker({ mcpServers:approvedMcpServers, type: 'start', prompt: String(prompt || '').slice(0, 20000), system: String(system || '').slice(0, 30000), model, tools, sessionId, chatId, memoryEnabled:!!memoryBridge&&memoryBridge.getSettings().shareMemory, baseUrl: `http://127.0.0.1:${address.port}/v1`, token: secret });
      // The worker reads the start request first and keeps stdin open for reviewed tool results.
      if (signal.aborted) abortRun();
      const result = await Promise.race([completed, exitError, aborted]);
      settled = true;
      lastCompletedAt=new Date().toISOString();return result;
    } finally {
      settled = true;
      clearTimeout(deadline);
      for(const pending of nativePending.values())pending.reject(new Error('Hermes task stopped.'));nativePending.clear();
      signal.removeEventListener('abort', abortRun);
      if (!runController.signal.aborted) runController.abort();
      if(terminating)await terminating;else if (!child.killed && child.exitCode === null) child.kill();
      await finishServer();
    }
  }

  return { status, run };
}

module.exports = { createHermesTaskEngine };
