# Stonic's independent ChatGPT connection

Open **SETTING → Profile & data → AI provider → ChatGPT account** and press
**Continue with ChatGPT**. Finish sign-in and consent in your system browser.
Back in Stonic, press **Load models**, choose a model, then **Use this model**.
Send a short chat message to confirm actual model access. The model list alone
does not establish entitlement. Available models and limits depend on your plan
and workspace; Stonic does not promise every model or unlimited usage.

Stonic runs its own JavaScript provider. It does not launch Hermes, use Hermes's
backend, or read Hermes/Codex account files. No ChatGPT password, session cookie,
or API key is requested by Stonic. Login happens on OpenAI's official site.

## Account and request handling

- Initial authorization uses dynamic public-client registration, Stonic's real
  name, a persistent host UUID, PKCE S256, state and an OIDC nonce. A temporary
  `127.0.0.1` callback listener starts before the browser opens.
- The issued `oaiapp_…` client ID is used for exchange and future sign-ins.
  Signed ID tokens are verified against the issuer's JWKS with audience,
  expiry, subject and nonce checks. Each verified registration stays separate.
- Stonic checks the granted `chatgpt.tokens.use.direct` permission before use.
  Credentials live in `data/workspace/security/chatgpt-accounts.enc`, protected
  with Windows DPAPI for the current Windows user. Host metadata contains no
  credentials. Secrets are excluded from browser storage and workspace exports.
- Token renewal is serialized across Stonic processes, respects renewal timing,
  and atomically stores rotating access/refresh tokens. Sign-out revokes the
  latest refresh token when reachable, clears local credentials, and retains the
  account's registration mapping for reconnecting. The UI reports if remote
  revocation could not be confirmed.
- The account's catalog comes from `GET https://api.openai.com/v1/models`.
  Conversations use `POST https://api.openai.com/v1/responses`, with streaming,
  `store:false`, explicit history, and namespace function tools. Reasoning and
  function output items are preserved through tool turns.
- Only `response.completed` marks a turn successful. Failed, incomplete and
  interrupted streams produce errors. Quota or permission failures never cause
  an automatic switch to API billing. Switching connections/accounts stops
  active work and pending agent reviews.

Chat, reviewed local agents, memory processing, text turns and Visual Hub HTML
generation share this provider. OpenAI-hosted computer use, image generation,
audio transcription and Realtime audio are not provided by this connection.
The [original Stonic voice engine](ORIGINAL-VOICE.md) can use this connection
for its text brain through a restricted local bridge. Its original Gemini
listening and speech still require the owner’s separate Gemini key.

## Source references and attribution

Reviewed on 27 October 2026:

- [Hermes Agent provider architecture](https://github.com/NousResearch/hermes-agent/blob/main/hermes_cli/auth_codex.py)
- [Hermes provider documentation](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/integrations/providers.md)
- [OpenAI: open-source sign-in flow](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)
- [OpenAI: profiles and sessions](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)
- [OpenAI: model catalog and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
- [OpenAI: preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)

Hermes was an architecture reference for separate account storage, refresh and
provider routing. Its older Codex client identity and `backend-api` endpoint
are not reused. Stonic implements the documented independent registration flow.
Downloaded reference copies are in `docs/provider-reference/`; the Hermes
sources are MIT licensed, copyright 2025 Nous Research. Its license is preserved
as `HERMES-LICENSE.txt`. `jose` supplies ID-token signature verification.

## Validation

`tests/chatgpt.test.cjs` uses signed fixture identities and a real local callback
listener, without contacting a real account. It covers PKCE/state/identity,
reconnect and account isolation, permission checks, cross-process-style refresh
serialization, rotating-token revocation, Responses tools and reasoning,
stream failures, and chat/agent/visual routing without an API key. Real browser
consent and a successfully completed live model turn remain the owner's setup
step. No real account credentials have been imported or used during testing.
