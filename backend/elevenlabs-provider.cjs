'use strict';

const DEFAULT_VOICE = 'JBFqnCBsd6RMkjVDRZzb';
const MODELS = new Set(['eleven_flash_v2_5', 'eleven_turbo_v2_5', 'eleven_multilingual_v2']);

function failure(message, status = 502, code = 'elevenlabs_request_failed') {
  return Object.assign(new Error(message), { status, code });
}

function createElevenLabsProvider({ fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');
  let apiKey = '', voiceId = DEFAULT_VOICE, model = 'eleven_flash_v2_5';
  function configure(options = {}) {
    if (typeof options.apiKey === 'string' && options.apiKey.trim()) {
      const key = options.apiKey.trim();
      if (key.length > 8192 || /[\x00-\x1f\x7f]/.test(key)) throw failure('Enter a valid ElevenLabs API key.', 400, 'invalid_elevenlabs_key');
      apiKey = key;
    }
    if (options.clearKey === true) apiKey = '';
    if (options.voiceId !== undefined) {
      const next = String(options.voiceId || '').trim();
      if (next && !/^[A-Za-z0-9_-]{3,100}$/.test(next)) throw failure('Enter a valid ElevenLabs voice ID.', 400, 'invalid_elevenlabs_voice');
      if (next) voiceId = next;
    }
    if (options.model !== undefined) {
      if (!MODELS.has(options.model)) throw failure('Choose a supported ElevenLabs speech model.', 400, 'invalid_elevenlabs_model');
      model = options.model;
    }
    return status();
  }
  function status() { return { configured: Boolean(apiKey), voiceId, model, enabled: false }; }
  async function catalog() {
    if (!apiKey) throw failure('Add an ElevenLabs API key to load your voices.', 409, 'elevenlabs_setup_required');
    let response;
    try {
      response = await fetchImpl('https://api.elevenlabs.io/v1/voices', {
        method: 'GET', headers: { 'xi-api-key': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(15000), redirect: 'error',
      });
    } catch (error) {
      throw failure('Stonic could not reach ElevenLabs. Check your internet connection.', 502, 'elevenlabs_unreachable');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      if (response.status === 401 || response.status === 403) throw failure('ElevenLabs rejected this API key. Check the key and its permissions.', response.status, 'elevenlabs_auth_failed');
      if (response.status === 429) throw failure('ElevenLabs reached its rate limit. Try again shortly.', 429, 'elevenlabs_rate_limited');
      throw failure('ElevenLabs could not load the voice list (HTTP ' + response.status + ').', response.status >= 500 ? 502 : response.status, 'elevenlabs_catalog_failed');
    }
    let payload;
    try { payload = await response.json(); } catch { throw failure('ElevenLabs returned an invalid voice list.', 502, 'elevenlabs_invalid_catalog'); }
    if (!Array.isArray(payload?.voices)) throw failure('ElevenLabs returned an invalid voice list.', 502, 'elevenlabs_invalid_catalog');
    const voices = payload.voices.filter(voice => typeof voice?.voice_id === 'string' && /^[A-Za-z0-9_-]{3,100}$/.test(voice.voice_id) && typeof voice?.name === 'string')
      .slice(0, 2000).map(voice => ({ id: voice.voice_id, name: String(voice.name).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 100), category: String(voice.category || '').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 40) }));
    return { voices, models: [...MODELS] };
  }
  async function speak({ text, signal } = {}) {
    if (!apiKey) throw failure('Add an ElevenLabs API key in Settings → Live voice.', 409, 'elevenlabs_setup_required');
    const input = String(text || '').trim();
    if (!input || input.length > 4096) throw failure('Enter a spoken reply between 1 and 4096 characters.', 400, 'invalid_elevenlabs_text');
    const timeout = AbortSignal.timeout(45000), requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response;
    try {
      const url = new URL('https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(voiceId) + '/stream');
      url.searchParams.set('output_format', 'mp3_44100_128');
      response = await fetchImpl(url.href, { method: 'POST', headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' }, body: JSON.stringify({ text: input, model_id: model, voice_settings: { stability: 0.45, similarity_boost: 0.8, speed: 1 } }), signal: requestSignal, redirect: 'error' });
    } catch (error) {
      if (signal?.aborted) throw Object.assign(new Error('Speech was cancelled.'), { status: 499, code: 'elevenlabs_cancelled' });
      if (timeout.aborted) throw failure('ElevenLabs speech took too long. Try a shorter reply.', 504, 'elevenlabs_timeout');
      throw failure('Stonic could not reach ElevenLabs. Check your internet connection.', 502, 'elevenlabs_unreachable');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const status = response.status;
      if (status === 401 || status === 403) throw failure('ElevenLabs rejected its saved API key or permissions. Check Voice settings.', status, 'elevenlabs_auth_failed');
      if (status === 429) throw failure('ElevenLabs reached its usage or rate limit. Check your ElevenLabs plan.', 429, 'elevenlabs_rate_limited');
      if (status === 404) throw failure('The selected ElevenLabs voice or model is unavailable. Check Voice settings.', 404, 'elevenlabs_voice_unavailable');
      throw failure('ElevenLabs speech failed (HTTP ' + status + ').', status >= 500 ? 502 : status, 'elevenlabs_request_failed');
    }
    const chunks = []; let size = 0;
    try {
      if (response.body) {
        const reader = response.body.getReader();
        const abort = () => { void reader.cancel().catch(() => {}); };
        requestSignal.addEventListener('abort', abort, { once: true });
        try {
          while (true) {
            requestSignal.throwIfAborted();
            const { value, done } = await reader.read();
            requestSignal.throwIfAborted();
            if (done) break;
            size += value.byteLength;
            if (size > 15000000) throw failure('The ElevenLabs speech response was too large.', 502, 'elevenlabs_response_too_large');
            chunks.push(Buffer.from(value));
          }
        } finally { requestSignal.removeEventListener('abort', abort); await reader.cancel().catch(() => {}); reader.releaseLock(); }
      } else {
        const data = Buffer.from(await response.arrayBuffer());
        if (data.length > 15000000) throw failure('The ElevenLabs speech response was too large.', 502, 'elevenlabs_response_too_large');
        chunks.push(data); size = data.length;
      }
    } catch (error) {
      if (signal?.aborted) throw Object.assign(new Error('Speech was cancelled.'), { status: 499, code: 'elevenlabs_cancelled' });
      if (timeout.aborted) throw failure('ElevenLabs speech took too long. Try a shorter reply.', 504, 'elevenlabs_timeout');
      if (error?.code) throw error;
      throw failure('The ElevenLabs speech stream ended unexpectedly. Try again.', 502, 'elevenlabs_stream_interrupted');
    }
    if (!size) throw failure('ElevenLabs returned no speech audio.', 502, 'elevenlabs_empty_audio');
    return { audio: Buffer.concat(chunks).toString('base64'), mime: 'audio/mpeg' };
  }
  return { configure, status, catalog, speak };
}

module.exports = { createElevenLabsProvider, DEFAULT_VOICE, MODELS };
