# Spoken chat replies

New chat answers from Agent and the typed Voice composer are spoken automatically when **Voice replies on** is enabled. The same original Gemini speaker used by live conversation reads the existing answer; it does not ask a second model to generate another reply. The assistant message remains visible in chat.

The reply controls below Voice / Agent / Notes allow muting automatic speech, stopping playback and retrying playback if the browser needs a click. A message's **Read aloud** action uses the same original voice even when automatic speech is muted. The preference is also available in Settings → Live voice.

Standalone playback does not open the microphone. A long reply is sent in word-boundary chunks, with one chunk prepared ahead while the current chunk plays. Cancelling or asking the next question stops outstanding synthesis and playback; old responses cannot resume over a newer reply. An answer typed during a live call is queued through that call's original voice without closing its microphone.

The original voice engine must be configured with a Gemini speech key. Missing setup, quota, synthesis and playback failures are shown rather than silently switching voices. The selected model still creates the chat answer; Google receives the answer text to generate its voice. Neither speech audio nor the Gemini key is saved by this feature.

All input text is retained through a bounded speech request. Standalone playback uses short requests; active-call delivery accepts up to 131,072 characters. Oversized input, malformed audio and provider failures are rejected explicitly. Local WAV responses have a 32 MiB audio limit and synthesis requests have a five-minute timeout.

Deployment backs up changed source files under `archive/before-spoken-chat-*`. Restart Stonic after updating the backend and Python voice files. Re-enter the Gemini key in Live voice after restart because speech credentials are held only in memory.

Validation: 70 JavaScript and 20 Python tests passed. Tests cover full-answer playback order and final tails, bounded prefetch, mute/manual read-aloud, Stop and stale callbacks, autoplay retry, existing-call delivery, original character voice selection, owner authentication, cancellation, WAV limits and clear setup/provider failures. No real microphone or provider was used in these checks. Browser checks verified the preference toggle and persistence, panel placement and desktop layout without contacting a speech provider.
