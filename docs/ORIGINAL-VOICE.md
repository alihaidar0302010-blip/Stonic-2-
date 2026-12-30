# Original Stonic voice in Stonic 2

The main voice button now uses the recovered Stonic Python/Pipecat engine.
**SETTING → Live voice** opens its setup directly. It does not require an OpenAI
Realtime model. New workspaces select this engine by default.

The preserved engine supplies its original Silero VAD, Smart Turn and transcript
turn detection, interruptions, Gemini listening, expressive speech processing,
and Charon/Aoede character voices. Listening remains Gemini streaming; Whisper is inactive. Expressive Gemini TTS is selected by default;
the original Standard Gemini Live speech option is also available.

Replies can use **Use selected Stonic model**, including a signed-in ChatGPT
account. A restricted authenticated loopback bridge connects Pipecat to Stonic's
provider. Stonic keeps OAuth credentials; the voice process receives a separate
temporary bridge credential. Text streams, cancellation and failures pass
through this bridge. Voice does not receive owner APIs or desktop-control tools.

## Setup

1. Connect ChatGPT or your API provider and choose a model.
2. Open **SETTING → Live voice** and enter your own Gemini speech key. Get one
   through [Google AI Studio](https://aistudio.google.com/app/apikey). Do not put
   the key in chat or project files.
3. Press **Connect original voice**, then **Start conversation** when ready to
   enable your microphone. Character selection chooses Charon or Aoede.

The original listening and speech services run on Google's servers. Copying
the engine does not transfer Stonic's cloud subscription or server credentials.
The ChatGPT subscription supplies supported model text access, rather than
Gemini speech service access. The Gemini key is encrypted for the current Windows account and restored after
restarting Stonic. Model and voice preferences are saved separately without
credentials. Leave key fields blank to keep a saved key; Remove forgets it.
Keys are excluded from workspace exports.

Original model defaults are populated from the recovered settings file. If an
account does not offer them, Voice and model settings lets the owner select
supported Gemini listening/speech model IDs. No automatic voice substitution is
performed. Service availability and quota are checked when a call starts.

## Listening and turn timing

Completed-sentence silence defaults to 650 ms, with a 1.5-second fallback for
Smart Turn judgments that remain incomplete (previously 1.2 and 3 seconds).
The original protection against replying before transcription finishes remains.
VAD starts after 180 ms, stops after 300 ms, and uses confidence 0.65. The owner
can choose a 450, 650, 1000 or 1500 ms completed-sentence pause in Live voice.
Relaxed and Long also extend the incomplete fallback to 2 and 3 seconds.
These are turn-detection thresholds, not guaranteed total reply times.

Echo cancellation, noise suppression and automatic gain remain enabled, with
mono input preferred. Listening/thinking feedback follows service events, and
short output gaps do not flicker the avatar state. Voice text requests use low
reasoning effort on the ChatGPT connection. Other chat/agent effort is unchanged.
The safe voice status includes per-call latency and listener reconnect counters,
without recordings or transcript text.

See [Voice tuning](VOICE-TUNING.md) for validation and limits.

## Verification

`npm test` includes original-engine configuration, key non-persistence, bridge
access control, streaming failures, cancellation and browser signaling with
simulated media. `node tools/check-original-voice.cjs` starts the real recovered
Python engine, configures it using a fixture key, and exercises the original
Pipecat LLM adapter against a local fixture stream. It opens no microphone and
makes no Gemini requests. Live listening and playback require the owner's
speech key and microphone permission and have not been certified by those tests.

References: [Google Live API](https://ai.google.dev/gemini-api/docs/live-api/get-started-sdk)
and [Gemini speech generation](https://ai.google.dev/gemini-api/docs/speech-generation).

## Connected-call silence repair — October 31, 2026

The original right panel now exposes voice reply on/off, preparation/playback status, Play reply, Play voice, Stop and Voice setup. Playback failures remain visible in System logs. Remote WebRTC tracks attach even when the peer sends no MediaStream container; a blocked player can be resumed without reopening the microphone.

The live TTS context no longer treats provider generation time as an empty playback queue. A keepalive runs only while the original speaker is synthesizing, including gaps between audio chunks. It stops on cancellation or completion; a provider that produces nothing for 60 seconds still reports a timeout. The normal playback drain timer remains short. Real Pipecat fixtures reproduced the premature context closure before the fix and verified delayed audio, full tails, Stop and provider timeout afterward.

If a streaming request completes without any audio, that sentence gets one buffered retry using the exact same Gemini model, voice and style. Buffered WAV output is decoded to PCM before playback. It never repeats a partially spoken sentence, an interrupted request, or an authentication/quota failure.

Gemini thinking selections are sent through the Smart router to the provider's supported reasoning field. Timeout, unavailable-model, permissions and quota failures have specific redacted messages. The owner's selected conversation model was changed to Gemini 3.1 Flash-Lite after the complete conversation-and-tools test succeeded while the previous selected models timed out or reached request limits; this is a saved local model choice, not an automatic switch to another provider. The Gemini speech model and original Aoede/Charon voices remain selected.

Voice tests include the actual shipped Pipecat context machinery, synthetic delayed PCM, playback rejection/retry, cancellation and late callbacks. A generated test phrase also returned valid WAV audio through the real isolated speech engine without opening a microphone. These automated checks establish synthesis and delivery behavior. Physical playback was checked separately in the owner's live trial below.

After deployment and reconnection on October 31, 2026, the owner confirmed that Stonic speaks again. The saved working conversation setup is Gemini 3.1 Flash-Lite with Low thinking; the original Gemini speech model and voice selection are retained.

## Conversation polish — October 31, 2026

Fresh user VAD plus two consistent interim transcript updates over at least 180 milliseconds can now interrupt an active response before the final transcript arrives. A lone interim, unstable fragments, previous-turn fragments and verbatim multiword speaker echoes still wait for final confirmation. Idle listening remains immediate. The existing final-transcript fallback and full-answer playback protection remain in place.

Standalone typed answers send a smaller first speech chunk (at most 240 characters, previously 480), preferring a complete first sentence after 60 characters. Later chunks remain up to 1,560 characters with one prefetched chunk. This reduces text waiting in the first synthesis request; actual playback latency still depends on the provider. All answer text and the final tail are preserved.

The original dashboard, floating avatar and living wallpaper can now consume the actual speaker frequency and waveform analyser, rather than a uniform volume substitute. Microphone and speaker analysers remain distinct. Brief phrase pauses preserve the speaking animation for up to 600 milliseconds, while real stop events still change state immediately. Typed speech supplies the same analyser interface and releases it after playback.

Chat, voice and factual task updates share the selected character name and personality. A changed character, custom gender, prompt or selected model is refreshed on the next voice configuration request without reentering credentials. Original Gemini voice choices remain unchanged. Conversational guidance favors a short useful opening, the user's language and a tone appropriate to the question; it preserves detailed answers when needed and never invents task completion.

Offline regression tests cover early interruptions, noise/echo protection, complete answer playback, smaller first chunks, genuine avatar signal routing, character changes, and task delegation/progress with simulated providers. No automated test certifies the owner's room acoustics or physical microphone/speaker behavior.
