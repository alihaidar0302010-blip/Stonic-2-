'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGeminiProvider, DEFAULT_MODEL } = require('../backend/gemini-provider.cjs');

const KEY = 'fixture-gemini-key-kept-in-memory';
const CHAT_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const SEARCH_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
const messages = [{ role: 'user', content: 'Hello' }];
const answer = (message = { role: 'assistant', content: 'Hello back' }, extra = {}) => Response.json({ choices: [{ index: 0, finish_reason: 'stop', message }], ...extra });
const event = value => 'data: ' + (typeof value === 'string' ? value : JSON.stringify(value)) + '\n\n';
const delta = (value, finish_reason = null) => ({ choices: [{ index: 0, delta: value, finish_reason }] });
function setup(fetchImpl) {
  const calls = [];
  const provider = createGeminiProvider({ retryDelayImpl:async()=>{},fetchImpl: async (url, options) => { calls.push({ url, options }); return fetchImpl(url, options); } });
  provider.configure({ apiKey: KEY });
  return { provider, calls };
}
const stream = values => new Response(values.map(event).join(''), { headers: { 'content-type': 'text/event-stream' } });
const serializedError = error => JSON.stringify({ message: error.message, code: error.code, status: error.status, cause: error.cause });

test('voice thinking selection reaches Gemini and invalid levels never send a request',async()=>{
  const {provider,calls}=setup(async()=>answer());
  await provider.complete(messages,{reasoningEffort:'low'});
  assert.equal(JSON.parse(calls[0].options.body).reasoning_effort,'low');
  await provider.complete(messages,{reasoningEffort:'high'});
  assert.equal(JSON.parse(calls[1].options.body).reasoning_effort,'high');
  await assert.rejects(provider.complete(messages,{reasoningEffort:'unbounded'}),{code:'invalid_gemini_reasoning'});
  assert.equal(calls.length,2);
});

test('Gemini setup is private, atomic, defaults to the documented model, and requires an in-memory key', async () => {
  let calls = 0;
  const provider = createGeminiProvider({ fetchImpl: async () => { calls++; return answer(); } });
  assert.equal(DEFAULT_MODEL, 'gemini-3.8-flash');
  assert.deepEqual(provider.status(), { configured: false, model: DEFAULT_MODEL, capabilities: { models: true, streaming: true, tools: true } });
  await assert.rejects(provider.complete(messages), { status: 409, code: 'gemini_not_configured', setupRequired: true });
  await assert.rejects(provider.models(), { status: 409, code: 'gemini_not_configured' });
  assert.equal(calls, 0);
  assert.equal(provider.configure({ apiKey: '  ' + KEY + '  ', model: 'models/gemini-3.8-flash' }).configured, true);
  provider.configure({ apiKey: ' \n\t ', model: 'gemini-fixture' });
  assert.equal((await provider.complete(messages)).content, 'Hello back');
  assert.equal(provider.status().model, 'gemini-fixture');
  for (const options of [{ apiKey: null }, { apiKey: 'broken\r\nheader' }, { apiKey: 'x'.repeat(4097) }, { apiKey: 'replacement', model: 'https://elsewhere.invalid/model' }]) {
    assert.throws(() => provider.configure(options), { status: 400 });
  }
  assert.equal(provider.status().model, 'gemini-fixture');
  assert.ok(!JSON.stringify(provider).includes(KEY));
  assert.ok(!JSON.stringify(provider.status()).includes(KEY));
  assert.equal(provider.clear().configured, false);
  await assert.rejects(provider.complete(messages), { code: 'gemini_not_configured' });
  assert.equal(createGeminiProvider({ fetchImpl: async () => answer() }).status().configured, false);
});

test('Gemini chat uses the fixed official URL, Bearer headers, selected model, and existing tool message fields', async () => {
  const message = { role: 'assistant', content: null, extra_content: { google: { thought_signature: 'message-thought' } }, tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'notes', arguments: '{"query":"fixture"}' }, extra_content: { google: { thought_signature: 'tool-thought' } } }] };
  const usage = { prompt_tokens: 9, completion_tokens: 4, total_tokens: 13, completion_tokens_details: { reasoning_tokens: 2 } };
  const { provider, calls } = setup(async () => answer(message, { usage }));
  provider.configure({ baseURL: 'http://attacker.invalid', model: 'gemini-chat-fixture' });
  const tools = [{ type: 'function', function: { name: 'notes', parameters: { type: 'object', properties: {} } } }];
  const result = await provider.complete(messages, { maxTokens: 2048, tools, toolChoice: 'auto', baseURL: 'http://attacker.invalid' });
  assert.deepEqual(result, { message, content: '', usage });
  const first = calls[0];
  assert.equal(first.url, CHAT_URL);
  assert.equal(first.options.method, 'POST');
  assert.equal(first.options.redirect, 'error');
  assert.equal(first.options.headers.Authorization, 'Bearer ' + KEY);
  assert.ok(first.options.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(first.options.body), { model: 'gemini-chat-fixture', messages, max_tokens: 2048, tools, tool_choice: 'auto' });
  assert.ok(!first.options.body.includes(KEY));
  await provider.complete([...messages, result.message, { role: 'tool', tool_call_id: 'call-1', content: 'Found a note' }], { model: 'models/gemini-other-fixture' });
  assert.deepEqual(JSON.parse(calls[1].options.body).messages[1], message);
  assert.equal(JSON.parse(calls[1].options.body).model, 'gemini-other-fixture');
  assert.equal(provider.status().model, 'gemini-chat-fixture');
});

test('Gemini web research uses the fixed native grounding endpoint and returns validated citations',async()=>{
  const {provider,calls}=setup(async(url,options)=>{
    assert.equal(url,SEARCH_URL+'gemini-3.8-flash:generateContent');
    assert.equal(options.headers['x-goog-api-key'],KEY);
    assert.equal(options.redirect,'error');
    return Response.json({candidates:[{content:{parts:[{text:'A current, sourced summary.'}]},groundingMetadata:{webSearchQueries:['current fixture query'],groundingChunks:[{web:{uri:'https://example.com/article',title:'Example source'}},{web:{uri:'javascript:alert(1)',title:'Unsafe source'}},{web:{uri:'https://example.com/article',title:'Duplicate'}}]}}]});
  });
  provider.configure({model:'gemini-3.8-flash'});
  const result=await provider.research('Search YouTube for Stonic');
  const body=JSON.parse(calls[0].options.body);
  assert.deepEqual(body.tools,[{google_search:{}}]);
  assert.equal(body.contents[0].parts[0].text.includes('Search YouTube for Stonic'),true);
  assert.ok(!calls[0].url.includes(KEY));
  assert.ok(!calls[0].options.body.includes(KEY));
  assert.deepEqual(result,{text:'A current, sourced summary.',sources:[{title:'Example source',url:'https://example.com/article'}],queries:['current fixture query'],searched:true});
});

test('Gemini web research rejects invalid queries and reports missing grounding summaries',async()=>{
  let calls=0;const {provider}=setup(async()=>{calls++;return Response.json({candidates:[{content:{parts:[]}}]});});
  await assert.rejects(provider.research('  '),{code:'invalid_gemini_research_query'});
  await assert.rejects(provider.research('x'.repeat(1201)),{code:'invalid_gemini_research_query'});
  await assert.rejects(provider.research('model search'),{code:'gemini_research_empty'});
  assert.equal(calls,1);
});

test('Gemini validates model names and output options before making a request', async () => {
  const { provider, calls } = setup(async () => answer());
  for (const model of ['', 'x'.repeat(181), 'some/model', 'model?key=secret', 'model#fragment', 'white space', {}, 1]) {
    assert.throws(() => provider.configure({ model }), { code: 'invalid_gemini_model' });
    await assert.rejects(provider.complete(messages, { model }), { code: 'invalid_gemini_model' });
  }
  for (const maxTokens of [0, -1, 1.5, '2048', 1048577]) await assert.rejects(provider.complete(messages, { maxTokens }), { code: 'invalid_gemini_token_limit' });
  await assert.rejects(provider.complete([]), { code: 'invalid_gemini_messages' });
  await assert.rejects(provider.complete(messages, null), { code: 'invalid_gemini_settings' });
  await assert.rejects(provider.complete(messages, { tools: {} }), { code: 'invalid_gemini_tools' });
  await assert.rejects(provider.complete(messages, { onDelta: true }), { code: 'invalid_gemini_callback' });
  await assert.rejects(provider.complete(messages, { signal: {} }), { code: 'invalid_gemini_signal' });
  const cyclic = { role: 'user' }; cyclic.content = cyclic;
  await assert.rejects(provider.complete([cyclic]), { code: 'invalid_gemini_messages' });
  assert.equal(calls.length, 0);
});

test('Gemini HTTP, transport, and successful-status error payloads redact keys and tokens', async () => {
  const secrets = [KEY, 'other-bearer-secret', 'another-token-secret', 'AIza' + 'a'.repeat(35), 'quoted-token-secret'];
  for (const httpStatus of [401, 403, 429, 500]) {
    const { provider } = setup(async () => Response.json({ error: { code: KEY, message: 'Useful quota detail ' + KEY + ' Bearer ' + secrets[1] + ' token=' + secrets[2] + ' ' + secrets[3] + ' {"access_token":"' + secrets[4] + '"}' } }, { status: httpStatus }));
    await assert.rejects(provider.complete(messages), error => {
      assert.equal(error.status, httpStatus === 500 ? 502 : httpStatus);
      assert.equal(error.code, 'gemini_provider_error');
      assert.match(error.message, /Useful quota detail/);
      for (const secret of secrets) assert.ok(!serializedError(error).includes(secret));
      return true;
    });
  }
  const network = setup(async () => { throw Object.assign(new Error('Transport failed ' + KEY + ' Bearer ' + secrets[1]), { code: KEY, cause: new Error(KEY) }); }).provider;
  await assert.rejects(network.complete(messages), error => {
    assert.equal(error.code, 'gemini_request_failed');
    for (const secret of secrets) assert.ok(!serializedError(error).includes(secret));
    return true;
  });
  const payloadError = setup(async () => Response.json({ error: { message: KEY } })).provider;
  await assert.rejects(payloadError.complete(messages), error => !serializedError(error).includes(KEY) && error.code === 'gemini_provider_error');
  const html = setup(async () => new Response('<html>' + KEY + '</html>', { status: 502 })).provider;
  await assert.rejects(html.complete(messages), error => !serializedError(error).includes(KEY));
});

test('transient Google failures retry at most twice with the identical model, key and request',async()=>{
  const requests=[],waits=[];let cancelled=0;
  const provider=createGeminiProvider({retryDelayImpl:async(ms,signal)=>{assert.equal(signal.aborted,false);waits.push(ms);},fetchImpl:async(url,options)=>{requests.push({url,options});return requests.length<3?new Response(new ReadableStream({cancel(){cancelled++;}}),{status:requests.length===1?503:502}):answer();}});provider.configure({apiKey:KEY,model:'fixture-model'});
  const result=await provider.complete(messages,{reasoningEffort:'low',tools:[]});assert.equal(result.content,'Hello back');assert.deepEqual(waits,[1000,2500]);assert.equal(cancelled,2);assert.equal(requests.length,3);assert.equal(new Set(requests.map(r=>r.options.body)).size,1);assert.equal(new Set(requests.map(r=>r.options.headers.Authorization)).size,1);assert.ok(requests.every(r=>r.url===CHAT_URL&&JSON.parse(r.options.body).model==='fixture-model'));
});

test('persistent overload preserves its real HTTP status and safe retry count',async()=>{
  const h=setup(async()=>new Response('Unavailable '+KEY,{status:503}));await assert.rejects(h.provider.complete(messages),error=>error.upstreamStatus===503&&error.retryAttempts===2&&!serializedError(error).includes(KEY));assert.equal(h.calls.length,3);
  for(const status of [400,401,403,404,429]){const single=setup(async()=>Response.json({error:{message:'Fixture'}},{status}));await assert.rejects(single.provider.complete(messages));assert.equal(single.calls.length,1,'Do not repeat setup, key, quota or request errors');}
});

test('Retry-After is respected and a long provider pause does not trigger rapid retries',async()=>{
  const waits=[];let calls=0;const p=createGeminiProvider({retryDelayImpl:async ms=>waits.push(ms),fetchImpl:async()=>++calls===1?new Response('',{status:503,headers:{'retry-after':'3'}}):answer()});p.configure({apiKey:KEY});await p.complete(messages);assert.deepEqual(waits,[3000]);
  const h=setup(async()=>new Response('',{status:503,headers:{'retry-after':'60'}}));await assert.rejects(h.provider.complete(messages),error=>error.upstreamStatus===503&&error.retryAttempts===0);assert.equal(h.calls.length,1);
});

test('cancelling during real backoff stops before another Gemini attempt',async()=>{
  let enter;const entered=new Promise(resolve=>enter=resolve),controller=new AbortController();let calls=0;
  const provider=createGeminiProvider({fetchImpl:async()=>{calls++;return new Response(new ReadableStream({cancel(){enter();}}),{status:503});}});provider.configure({apiKey:KEY});
  const pending=provider.complete(messages,{signal:controller.signal}),rejected=assert.rejects(pending,{name:'AbortError',code:'gemini_request_cancelled'});await entered;await new Promise(resolve=>setImmediate(resolve));controller.abort();await rejected;assert.equal(calls,1);
});

test('a partial successful stream is never repeated after a disconnect',async()=>{
  const h=setup(async()=>stream([delta({content:'Already spoken'} )]));const parts=[];await assert.rejects(h.provider.complete(messages,{onDelta:text=>parts.push(text)}),{code:'gemini_stream_interrupted'});assert.deepEqual(parts,['Already spoken']);assert.equal(h.calls.length,1);
});

test('Gemini rejects invalid JSON, missing assistant messages, and truncated or blocked completions', async () => {
  for (const response of [new Response('not json'), Response.json({ choices: [] }), Response.json({ choices: [{ message: { role: 'assistant', content: null } }] })]) {
    const { provider } = setup(async () => response);
    await assert.rejects(provider.complete(messages), { code: 'gemini_invalid_response' });
  }
  for (const reason of ['length', 'content_filter', 'SAFETY', 'unexpected']) {
    const { provider } = setup(async () => Response.json({ choices: [{ message: { role: 'assistant', content: 'Partial' }, finish_reason: reason }] }));
    await assert.rejects(provider.complete(messages), { code: 'gemini_response_incomplete' });
  }
});

test('Gemini model discovery paginates only on Google, filters non-chat models, and never puts the key in a URL', async () => {
  const native = (name, fields = {}) => ({ name: 'models/' + name, supportedGenerationMethods: ['generateContent'], ...fields });
  const { provider, calls } = setup(async (url) => {
    if (!new URL(url).searchParams.has('pageToken')) return Response.json({ models: [
      native('gemini-3.8-flash', { displayName: 'Gemini Flash', inputTokenLimit: 1000, outputTokenLimit: 500 }),
      native('gemini-embedding-001'), native('gemini-flash-preview-tts'), native('gemini-live-audio'), native('gemini-image-preview'),
      native('gemini-old', { supportedGenerationMethods: ['embedContent'] }), native('imagen-generate'), native('gemini-invalid/path'),
    ], nextPageToken: 'https://attacker.invalid/?x=1' });
    return Response.json({ models: [native('gemini-3.8-flash', { displayName: 'Gemini Flash', inputTokenLimit: 1000, outputTokenLimit: 500 }), native('gemini-pro-fixture', { displayName: 'Model ' + KEY, description: 'Bearer private-discovery-token' })] });
  });
  const result = await provider.models();
  assert.deepEqual(result.map(model => model.id), ['gemini-3.8-flash', 'gemini-pro-fixture']);
  assert.deepEqual(result[0], { id: 'gemini-3.8-flash', name: 'gemini-3.8-flash', displayName: 'Gemini Flash', inputTokenLimit: 1000, outputTokenLimit: 500 });
  assert.ok(!JSON.stringify(result).includes(KEY));
  assert.ok(!JSON.stringify(result).includes('private-discovery-token'));
  assert.equal(calls.length, 2);
  for (const { url, options } of calls) {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://generativelanguage.googleapis.com');
    assert.equal(parsed.pathname, '/v1beta/models');
    assert.equal(parsed.searchParams.get('pageSize'), '1000');
    assert.ok(!url.includes(KEY));
    assert.equal(options.headers['x-goog-api-key'], KEY);
    assert.equal(options.redirect, 'error');
  }
  assert.equal(new URL(calls[1].url).searchParams.get('pageToken'), 'https://attacker.invalid/?x=1');
});

test('Gemini model discovery rejects failures, malformed results, and repeated pagination', async () => {
  for (const response of [Response.json({ error: { message: KEY } }, { status: 403 }), Response.json({ data: [] }), Response.json({ models: [], nextPageToken: {} })]) {
    const { provider } = setup(async () => response);
    await assert.rejects(provider.models(), error => !serializedError(error).includes(KEY) && error.status >= 400);
  }
  const repeated = setup(async () => Response.json({ models: [], nextPageToken: 'again' }));
  await assert.rejects(repeated.provider.models(), { code: 'gemini_invalid_response' });
  assert.equal(repeated.calls.length, 2);
});

test('Gemini streaming handles byte-split UTF-8 and CRLF, reports text deltas, and captures final usage', async () => {
  const text = [delta({ role: 'assistant', content: 'Hello ' }), delta({ content: '🌍' }), delta({}, 'stop'), { choices: [], usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } }, '[DONE]'].map(event).join('').replaceAll('\n', '\r\n');
  const encoded = new TextEncoder().encode(text);
  let cancelled = false;
  const { provider, calls } = setup(async () => new Response(new ReadableStream({ start(controller) { for (const byte of encoded) controller.enqueue(Uint8Array.of(byte)); }, cancel() { cancelled = true; } })));
  const chunks = [];
  const result = await provider.complete(messages, { onDelta: part => chunks.push(part) });
  assert.deepEqual(chunks, ['Hello ', '🌍']);
  assert.deepEqual(result, { message: { role: 'assistant', content: 'Hello 🌍' }, content: 'Hello 🌍', usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } });
  assert.equal(JSON.parse(calls[0].options.body).stream, true);
  assert.deepEqual(JSON.parse(calls[0].options.body).stream_options, { include_usage: true });
  assert.equal(cancelled, true);
});

test('Gemini streaming preserves parallel tool calls and thought signatures for subsequent tool turns', async () => {
  const { provider, calls } = setup(async (_url, options) => JSON.parse(options.body).stream ? stream([
    delta({ extra_content: { google: { thought_signature: 'assistant-signature' } }, tool_calls: [{ index: 1, id: 'call-2', type: 'function', function: { name: 'second', arguments: '{' } }, { index: 0, id: 'call-1', type: 'function', function: { name: 'first', arguments: '{"q":' }, extra_content: { google: { thought_signature: 'tool-signature' } } }] }),
    delta({ tool_calls: [{ index: 0, function: { arguments: '"value"}' } }, { index: 1, function: { arguments: '}' } }] }),
    delta({}, 'tool_calls'), '[DONE]',
  ]) : answer());
  const chunks = [];
  const result = await provider.complete(messages, { onDelta: part => chunks.push(part) });
  assert.deepEqual(chunks, []);
  assert.equal(result.content, '');
  assert.equal(result.message.extra_content.google.thought_signature, 'assistant-signature');
  assert.deepEqual(result.message.tool_calls, [
    { id: 'call-1', type: 'function', function: { name: 'first', arguments: '{"q":"value"}' }, extra_content: { google: { thought_signature: 'tool-signature' } } },
    { id: 'call-2', type: 'function', function: { name: 'second', arguments: '{}' } },
  ]);
  await provider.complete([...messages, result.message, { role: 'tool', tool_call_id: 'call-1', content: 'OK' }]);
  assert.deepEqual(JSON.parse(calls[1].options.body).messages[1], result.message);
});

test('Gemini streaming supports multiline data and ignores SSE comments and unrelated fields', async () => {
  const payload = ': keepalive\r\nid: event-1\r\nevent: message\r\ndata: {"choices":\r\ndata: [{"index":0,"delta":{"content":"Works"},"finish_reason":"stop"}]}\r\n\r\ndata: [DONE]';
  const { provider } = setup(async () => new Response(payload));
  assert.equal((await provider.complete(messages, { onDelta() {} })).content, 'Works');
});

test('Gemini streaming rejects partial EOF, missing terminal markers, invalid events, and blocked responses', async () => {
  const fixtures = [
    [delta({ content: 'Partial' })],
    [delta({ content: 'Partial' }), delta({}, 'stop')],
    [delta({ content: 'Partial' }), '[DONE]'],
    ['[DONE]'],
    [delta({ content: 'Partial' }), delta({}, 'length'), '[DONE]'],
    [delta({ content: 'Partial' }), delta({}, 'content_filter'), '[DONE]'],
    [delta({ content: 'Partial' }), '{broken JSON', '[DONE]'],
    [delta({ tool_calls: [{ index: -1, id: 'bad' }] }), delta({}, 'tool_calls'), '[DONE]'],
  ];
  for (const fixture of fixtures) {
    const { provider } = setup(async () => stream(fixture));
    await assert.rejects(provider.complete(messages, { onDelta() {} }), error => ['gemini_stream_interrupted', 'gemini_invalid_response', 'gemini_response_incomplete'].includes(error.code));
  }
});

test('Gemini streaming surfaces redacted errors even after text and a finish reason', async () => {
  const frames = [delta({ content: 'Partial' }), delta({}, 'stop'), { error: { message: 'Quota ' + KEY + ' Bearer streamed-secret' } }, '[DONE]'];
  const { provider } = setup(async () => stream(frames));
  const received = [];
  await assert.rejects(provider.complete(messages, { onDelta: value => received.push(value) }), error => {
    assert.equal(error.code, 'gemini_provider_error');
    assert.match(error.message, /Quota/);
    assert.ok(!serializedError(error).includes(KEY));
    assert.ok(!serializedError(error).includes('streamed-secret'));
    return true;
  });
  assert.deepEqual(received, ['Partial']);
  const errorEvent = setup(async () => new Response('event: error\ndata: {"message":"Explicit failure"}\n\n'));
  await assert.rejects(errorEvent.provider.complete(messages, { onDelta() {} }), /Explicit failure/);
});

for (const action of ['clear', 'cancelRequests', 'rotate']) test('Gemini ' + action + ' aborts in-flight requests without exposing credentials', async () => {
  let entered;
  const ready = new Promise(resolve => { entered = resolve; });
  let signal;
  const { provider } = setup(async (_url, options) => {
    signal = options.signal; entered();
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error(KEY)), { once: true }));
  });
  const pending = provider.complete(messages);
  const result = assert.rejects(pending, error => error.name === 'AbortError' && error.code === 'gemini_request_cancelled' && !serializedError(error).includes(KEY));
  await ready;
  if (action === 'rotate') provider.configure({ apiKey: 'replacement-key' });
  else provider[action]();
  await result;
  assert.equal(signal.aborted, true);
  assert.equal(provider.status().configured, action !== 'clear');
});

test('Gemini external cancellation works before fetch and while reading a pending response body', async () => {
  const before = new AbortController(); before.abort(new Error(KEY));
  const stopped = setup(async () => answer());
  await assert.rejects(stopped.provider.complete(messages, { signal: before.signal }), { code: 'gemini_request_cancelled' });
  assert.equal(stopped.calls.length, 0);
  for (const streaming of [false, true]) {
    let reading, cancelled = false;
    const ready = new Promise(resolve => { reading = resolve; });
    const { provider } = setup(async () => new Response(new ReadableStream({ pull() { reading(); }, cancel() { cancelled = true; } })));
    const controller = new AbortController();
    const pending = provider.complete(messages, { signal: controller.signal, ...(streaming ? { onDelta() {} } : {}) });
    const result = assert.rejects(pending, { code: 'gemini_request_cancelled' });
    await ready;
    controller.abort(new Error(KEY));
    await result;
    assert.equal(cancelled, true);
  }
});

test('Gemini bounds oversized JSON and streaming events and cancels their readers', async () => {
  for (const streaming of [false, true]) {
    let cancelled = false, pulls = 0;
    const { provider } = setup(async () => new Response(new ReadableStream({ pull(controller) { pulls++; controller.enqueue(new TextEncoder().encode(streaming ? 'data: ' + 'x'.repeat(3000001) : 'x'.repeat(8000000))); }, cancel() { cancelled = true; } })));
    await assert.rejects(provider.complete(messages, streaming ? { onDelta() {} } : {}), { code: 'gemini_response_too_large' });
    assert.equal(cancelled, true);
    assert.ok(pulls <= (streaming ? 3 : 5));
  }
});
