# Replies stopping before speech finishes

## Changes

The original pipeline previously allowed a short VAD sound to start a new user turn immediately, even while Stonic was generating or playing a reply. Pipecat then cancelled generation and cleared queued speech. The new turn-start strategy keeps immediate VAD detection while listening, but requires final recognized speech to interrupt an active reply. Interim transcription and microphone noise alone cannot discard that reply. A real final utterance, including a one-word stop, can still interrupt it.

A response observer protects the complete reply through the final frame leaving the audio transport. A pause between spoken chunks or the model finishing its text does not release this protection early. Old response frames cannot release protection for a newer response.

The browser now allows five seconds for a temporarily disconnected WebRTC connection to recover. Failed or closed connections still clean up immediately. Call teardown captures its own resources, and the next call waits for that cleanup; late events from a previous call cannot hang up its replacement.

## Validation and limits

The combined voice-cutoff and spoken-chat update passed all 70 JavaScript tests and 20 Python tests (90 total). Syntax checks passed for 51 JavaScript files. Python interruption tests use the shipped Pipecat runtime and synthetic frames; they do not open the microphone, record audio or call an AI provider. Tests include a real user-turn controller, late final transcription after VAD stop, Urdu interruption, phrase gaps, the unpunctuated final speech chunk, and returning to immediate listening after manual Stop.

The source changes address reproducible interruption and call-lifecycle failure paths. The reported room-audio incident was not recorded or reproduced with the user's microphone, so a live conversation is still needed to confirm the result in that environment. Provider quotas, provider audio errors and genuine network failures can still stop speech and should surface their errors.

Restarting Stonic loads the updated Python voice pipeline. Gemini speech keys are intentionally held only in memory and must be entered again in Live voice after an application restart. Saved ChatGPT account registrations remain in the existing secure account store.
