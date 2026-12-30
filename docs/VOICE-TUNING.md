# Gemini listening tuning

The active listener remains the original Gemini streaming transcription engine.
The original expressive Gemini voice and the user's selected ChatGPT model are
preserved. The incomplete Whisper experiment is parked under the staging
archive and is not included in this update.

| Control | Before | Tuned default |
|---|---:|---:|
| Completed-sentence silence | 1200 ms | 650 ms |
| Incomplete Smart Turn fallback | 3000 ms | 1500 ms |
| VAD speech start | 200 ms | 180 ms |
| VAD speech stop | 200 ms | 300 ms |
| VAD confidence | 0.70 | 0.65 |

The shorter waits affect when Stonic hands off a completed utterance. They do
not force a reply while the user is still speaking or while a final transcript
is pending. The slightly longer VAD stop stabilizes brief pauses inside words;
the lower confidence makes detection modestly more sensitive to quiet speech.
Actual room noise and microphone position still affect recognition.

The browser keeps echo cancellation, noise suppression and automatic gain,
prefers mono audio, and requests low input latency when supported. Background
microphone amplitude no longer replaces the thinking state. Short gaps in the
spoken reply hold the speaking state briefly instead of flickering. Stonic
returns to listening after speech without ending the call.

Voice text requests pass low reasoning effort to the ChatGPT Responses route.
The request remains streaming and successful only after response.completed.
The original Gemini speaker receives text as it arrives. No automatic provider,
voice or billing fallback was added.

The owner can select a longer completed-sentence pause in Live voice if the
shorter setting feels rushed. Safe runtime status at the authenticated
features/voice/original/status route includes completed turns, latency and
Gemini listener reconnect/stall counters; it contains no recordings or transcript.

Validation: the 25-test suite covers configuration, secret non-persistence,
streaming/error handling and browser call cleanup. Regression checks verify
that background microphone noise leaves thinking intact and short playback
gaps do not flicker. The real Python engine check validates the loaded timing,
short Urdu/Hindi/English answer detection, incomplete-sentence protection and
the Pipecat-to-Stonic model stream using fixtures. No microphone was opened in
these checks. Better real-world accuracy or a specific total reply latency has
not been certified by simulated tests.

A live text-only probe on 27 October 2026 completed through the selected
ChatGPT model in approximately 4.48 seconds. This was a single short response,
not an audio latency benchmark or a before/after comparison. It confirms that
model/network time can remain significant after turn-detection tuning.
