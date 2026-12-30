// Hermes ke liye Memory Core ka darwaza — local bridge ke `/v1/memory/*` raaste.
//
// ════════════════════════════════════════════════════════════════════════════
//  YE KIS KE LIYE HAI
// ════════════════════════════════════════════════════════════════════════════
//
//  Hermes ek alag (Python) process hai. Us ka `stonic-memory` plugin isi
//  darwaze se wohi yaadash parhta aur likhta hai jo voice istemal karti hai.
//  Database ko seedha Python se nahi khola jata: likhne wala ek hi rehta hai
//  (ye process), is liye do processes ke ek saath likhne ki kharabi mumkin
//  hi nahi.
//
//  Pehra (127.0.0.1 + Bearer key) stonic-bridge.js pehle hi laga chuka hota
//  hai; yahan sirf raaste hain.
//
// ── DO USOOL ────────────────────────────────────────────────────────────────
//
//  1. JALDI JAWAB. Hermes ka turn in calls par ruka hota hai. Yahan koi LLM
//     call nahi — sirf store aur talash (milliseconds).
//  2. KABHI LATAKNA NAHI. Bridge ke timeouts 0 hain; jawab na gaya to request
//     hamesha khuli rehti. Is liye har raasta try/catch mein hai aur nakaami
//     par bhi JSON jata hai.

const MAX_BODY_BYTES = 512 * 1024;

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (fn, value) => { if (!done) { done = true; fn(value); } };
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        finish(reject, Object.assign(new Error('body too large'), { status: 413 }));
        try { req.destroy(); } catch { /* pehle hi band */ }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return finish(resolve, {});
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        finish(resolve, body && typeof body === 'object' ? body : {});
      } catch {
        finish(reject, Object.assign(new Error('bad json'), { status: 400 }));
      }
    });
    req.on('error', (err) => finish(reject, err));
  });
}

const str = (v, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : '');

/**
 * @param {import('./service').MemoryService} svc
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 * @param {string} url  query ke baghair raasta
 */
async function handleMemoryBridgeRequest(svc, req, res, url) {
  const json = (status, payload) => {
    if (res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  };
  try {
    const route = url.replace(/^\/v1\/memory\//, '');

    if (req.method === 'GET' && route === 'status') {
      const s = svc.status();
      return json(200, { ok: true, enabled: !!s.enabled, paused: !!s.paused });
    }
    if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
    const body = await readJson(req);
    const sessionId = str(body.session_id, 200);

    switch (route) {
      case 'context': {
        const r = svc.contextBlock({ mind: 'hermes', channel: 'hermes', sessionId });
        return json(200, { ok: !!r.ok, enabled: r.enabled !== false, text: r.text || '' });
      }
      case 'recall': {
        const r = svc.recall({
          query: str(body.query), queryEn: str(body.query_en), mind: 'hermes',
          k: Number(body.k) || undefined, forPrompt: body.for_prompt === true,
          since: Number(body.since) || undefined, until: Number(body.until) || undefined,
          includePast: body.include_past === true,
        });
        return json(200, { ok: !!r.ok, status: r.status, text: r.text || '', count: (r.items || []).length });
      }
      case 'turns': {
        if (!sessionId) return json(400, { error: 'session_id required' });
        const turns = (Array.isArray(body.turns) ? body.turns : []).slice(0, 50).map((t) => ({
          speaker: t && t.role === 'assistant' ? 'assistant' : 'user',
          text: str(t && t.text, 20000),
          ts: Number(t && t.ts) || undefined,
          sourceRef: t && t.ref ? `${sessionId}:${str(String(t.ref), 120)}` : null,
        }));
        const r = svc.appendTurns({
          channel: 'hermes', sessionId, title: str(body.title, 200) || null,
          external: body.external === true, turns,
        });
        return json(200, { ok: !!r.ok, added: r.added || 0, paused: !!r.paused });
      }
      case 'session-end': {
        if (!sessionId) return json(400, { error: 'session_id required' });
        const r = svc.sessionEnded({ channel: 'hermes', sessionId });
        return json(200, { ok: !!r.ok });
      }
      case 'remember': {
        const r = svc.remember({
          text: str(body.text, 1000), source: 'hermes', channel: sessionId ? 'hermes' : undefined,
          sessionId: sessionId || undefined, pin: body.pin === true, about: str(body.about, 80),
        });
        return json(200, { ok: !!r.ok, message: r.message || '', reason: r.reason || '' });
      }
      case 'forget': {
        const r = svc.forgetByQuery({ query: str(body.query, 500), mind: 'hermes' });
        return json(200, { ok: !!r.ok, message: r.message || '', reason: r.reason || '' });
      }
      default:
        return json(404, { error: 'not_found' });
    }
  } catch (err) {
    return json(err && err.status ? err.status : 500, { error: err && err.status ? err.message : 'internal_error' });
  }
}

module.exports = { handleMemoryBridgeRequest };
