import {
  KEY_SETUP_KEYS,
  admitKeySetupRequest,
  keySetupStatus,
} from '../../../src/keySetupCore.mjs';
import { requestAisStreamStatus } from '../vessels/ais-live.js';
import { launchLibraryRequestHeaders } from '../space/launch-library.js';
import { launchLibraryRecentUrl } from '../../../src/data/spaceProviderRequests.js';

const CHECK_TIMEOUT_MS = 12_000;

function result(state, message) {
  return { state, message, checkedAt: new Date().toISOString() };
}

function httpResult(response, successMessage) {
  void response.body?.cancel().catch(() => {});
  if (response.status === 429)
    return result('limited', 'The provider rate-limited this check. Try again later.');
  if (response.status === 401 || response.status === 403)
    return result('invalid', 'The provider rejected this key or its permissions.');
  if (response.ok) return result('valid', successMessage);
  return result('unavailable', `The provider returned HTTP ${response.status}.`);
}

async function localGet(server, pathname) {
  const address = server.httpServer?.address?.();
  if (!address || typeof address === 'string' || !address.port)
    throw new Error('Local provider server is not ready.');
  const origin = `http://127.0.0.1:${address.port}`;
  return fetch(new URL(pathname, origin), {
    headers: { Origin: origin },
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  });
}

async function checkProvider(provider, server) {
  const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS);
  switch (provider) {
    case 'google-maps':
      return result(
        'manual',
        'Google checks browser keys against the page origin. Open Street View in God’s Eye View to confirm this key and its website restrictions.',
      );
    case 'openai':
      return httpResult(
        await fetch('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
          signal,
        }),
        'OpenAI accepted the key and returned its model list.',
      );
    case 'gemini':
      return httpResult(
        await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
          headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY },
          signal,
        }),
        'Gemini accepted the key and returned its model list.',
      );
    case 'aisstream': {
      const feed = requestAisStreamStatus();
      if (feed.status === 'live')
        return result('valid', 'The existing AISStream connection is receiving valid vessel data.');
      if (feed.status === 'auth-failed')
        return result('invalid', 'AISStream rejected this API key.');
      if (feed.status === 'down')
        return result('unavailable', 'The vessel feed is down. Check AISStream connectivity and retry later.');
      return result('pending', 'The single vessel feed is connecting. Test again after it receives its first valid message.');
    }
    case 'firms': {
      const key = encodeURIComponent(process.env.FIRMS_MAP_KEY || '');
      const response = await fetch(
        `https://firms.modaps.eosdis.nasa.gov/mapserver/mapkey_status/?MAP_KEY=${key}`,
        { signal, redirect: 'manual' },
      );
      if (response.status === 429)
        return httpResult(response, '');
      if (!response.ok) return httpResult(response, '');
      try {
        const payload = await response.json();
        void response.body?.cancel().catch(() => {});
        if (Number.isFinite(Number(payload?.current_transactions)) && Number.isFinite(Number(payload?.transaction_limit)))
          return result('valid', 'NASA FIRMS accepted the map key.');
        return result('invalid', 'NASA FIRMS did not recognize this map key.');
      } catch {
        return result('invalid', 'NASA FIRMS did not recognize this map key.');
      }
    }
    case 'tomtom': {
      const response = await localGet(server, '/api/tomtom/check');
      if (response.status === 200) return httpResult(response, 'TomTom accepted the key and returned a traffic tile.');
      if (response.status === 403) return result('invalid', 'TomTom rejected this key for Traffic Flow.');
      if (response.status === 429) return result('limited', 'TomTom is rate-limiting requests or today’s local traffic allowance is reached.');
      return httpResult(response, '');
    }
    case 'cesium-ion':
      return httpResult(
        await fetch('https://api.cesium.com/v1/assets/2/endpoint', {
          headers: { Authorization: `Bearer ${process.env.CESIUM_ION_TOKEN}` },
          signal,
        }),
        'Cesium ion accepted the token for its imagery asset.',
      );
    case 'opensky': {
      const form = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: process.env.OPENSKY_CLIENT_ID || '',
        client_secret: process.env.OPENSKY_CLIENT_SECRET || '',
      });
      let response;
      try {
        response = await fetch(
          'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form,
            signal,
          },
        );
      } catch {
        return result('unavailable', 'Could not reach OpenSky authentication. Check your connection and retry.');
      }
      if (response.status === 429) return httpResult(response, '');
      if (response.status === 401 || response.status === 403 || response.status === 400) {
        void response.body?.cancel().catch(() => {});
        return result('invalid', 'OpenSky rejected the client ID or secret.');
      }
      if (!response.ok) return httpResult(response, '');
      try {
        const payload = await response.json();
        void response.body?.cancel().catch(() => {});
        return payload?.access_token
          ? result('valid', 'OpenSky issued an authentication token.')
          : result('unavailable', 'OpenSky responded without an authentication token.');
      } catch {
        return result('unavailable', 'OpenSky returned an unreadable authentication response.');
      }
    }
    case 'mapillary': {
      const response = await localGet(server, '/api/mapillary/tiles/coverage/11/0/0');
      if ([200, 204, 404].includes(response.status))
        return httpResult(response, 'Mapillary accepted the token. This test tile has no imagery coverage.');
      if (response.status === 403) return result('invalid', 'Mapillary rejected this client token.');
      return httpResult(response, '');
    }
    case 'launch-library': {
      const url = launchLibraryRecentUrl(new Date());
      url.searchParams.set('limit', '1');
      url.searchParams.delete('mode');
      return httpResult(
        await fetch(url, {
          headers: launchLibraryRequestHeaders(),
          signal,
        }),
        'Launch Library accepted the token and returned a recent launch record.',
      );
    }
    default:
      return result('unavailable', 'This provider does not have a supported connection check.');
  }
}

function providerCheckEndpoint() {
  const respond = (res, status, payload) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'",
    });
    res.end(JSON.stringify(payload));
  };
  const install = (server) => {
      server.middlewares.use('/api/setup/check', (req, res) => {
        if (req.method !== 'POST') return respond(res, 405, { error: 'Method not allowed.' });
        const admission = admitKeySetupRequest({
          method: req.method,
          remoteAddress: req.socket?.remoteAddress,
          hostHeader: req.headers?.host,
          protocol: req.socket?.encrypted ? 'https:' : 'http:',
          origin: req.headers?.origin,
          contentType: req.headers?.['content-type'],
          proxyHeaders: req.headers || {},
          env: process.env,
        });
        if (!admission.ok) return respond(res, admission.status, { error: admission.error });
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (Buffer.byteLength(body, 'utf8') > 2048) req.destroy();
        });
        req.on('end', async () => {
          let parsed;
          try { parsed = JSON.parse(body || '{}'); }
          catch { return respond(res, 400, { error: 'Invalid provider check request.' }); }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || typeof parsed.provider !== 'string')
            return respond(res, 400, { error: 'Choose a provider to check.' });
          const entry = KEY_SETUP_KEYS.find((key) => key.id === parsed.provider && !key.hidden);
          if (!entry) return respond(res, 404, { error: 'Unknown provider.' });
          const configured = keySetupStatus(process.env).keys.find((key) => key.id === entry.id)?.set;
          if (!configured) return respond(res, 409, { id: entry.id, state: 'missing', message: 'Add all required credentials before testing this provider.' });
          try {
            const checked = await checkProvider(entry.id, server);
            respond(res, 200, { id: entry.id, ...checked });
          } catch {
            respond(res, 200, result('unavailable', 'The provider could not be reached. Check your internet connection and try again.'));
          }
        });
      });

  };
  return {
    name: 'gev-provider-check',
    apply: (_config, { command }) => command === 'serve',
    configureServer: install,
    configurePreviewServer: install,
  };
}

export { providerCheckEndpoint };
