# Voice and task handoff repair — 6 November 2026

Build **0.1.5**, revision **voice-task-repair-20261106**. The original Stonic 3.1.19 interface and saved voice credentials remain in use. The offline brain remains the default and 46 tool definitions are connected.

## What was observed

The real call was connected with a saved Gemini key, auto-speech on and quiet mode off, but reported a TTS context completing with no audio. A CPU-model turn processed 1,010 prompt tokens and generated 153 output tokens in about 95 seconds under load. The failed call also remained listed after hangup.

An isolated direct synthesis using the saved key returned a valid 138,284-byte WAV. A real Pipecat speaker check returned 128,164 bytes of PCM without errors. That probe observed the expressive Gemini TTS model reaching its daily quota; the existing same-provider Gemini Live fallback generated the audio. Credentials were not missing, and no new key was requested.

## Repairs

- A voice playback-drain heartbeat no longer swallows actual worker cancellation. This lets failed calls shut down and be replaced.
- The offline voice runtime's exact opening cue receives a local greeting without CPU inference. Ordinary spoken turns use a compact prompt, at most four recent text turns and a 96-token reply budget. Typed replies keep their configured budget. This is intended for short spoken replies; the small local model still has limited context and reasoning.
- Original voice offers retain the selected conversation in the private brain bridge. Conversation metadata is removed from the Python WebRTC offer fields.
- Task follow-ups read actual saved task progress, results and errors rather than asking the model to guess. English, Hindi and Urdu examples from the reported conversation are covered, including completion updates and other-agent status.
- “Open the review” and the original Review button reveal and focus the existing task card. They do not approve it. The card stays in Stonic's workspace.
- Clear blueprint/diagram creation requests, including the reported Hindi request, select Visual Hub directly. Offline visuals request compact illustrative SVG instead of an oversized page. They are illustrative diagrams, not certified engineering plans.
- A completed visual task selects its generated document in Visual Hub, rather than leaving it only in the library.

## Verification

- **342 JavaScript tests passed**, serially on this 12 GB PC.
- **43 relevant Python voice tests passed**: 17 interruption, 10 read-aloud, 8 same-model TTS recovery and 8 real Pipecat context tests, including shutdown during pending synthesis.
- **165 JavaScript files passed syntax checks.**
- Updated browser workflows passed for original task reviews, same-workspace review opening, saved settings, offline startup, streamed chat, voice-style tasks without a chat ID and completed visual display.
- A full call through Stonic's browser playback path used a **virtual silent microphone** and the **real saved Gemini speaker**. It received non-zero output audio, had no playback block or voice errors, and completed its cold connection/audio check in **29904 ms**. No physical microphone was recorded. This probe used the local opening greeting.
- The running desktop's actual offline model separately answered “What is rain? Answer in one short sentence.” with “Rain is water that falls from the sky.” in **8011 ms**. This is an observation, not a latency guarantee.

An initial parallel browser/model check overloaded the machine, and a cold live probe timed out. A serial rerun passed. An existing settings test was updated to wait for its save request rather than racing the asynchronous write. These failed preliminary attempts are not represented as passes.

## Desktop result and limits

The desktop was closed with no active task before launch. The updated desktop is running with offline brain selected, auto-speech enabled, saved voice configuration present and 46 tools available. The earlier sedan-blueprint run was not completed or automatically approved. No external messages or phone calls were sent.

Gemini listening and speech still need internet and available provider quota. The CPU brain may still take seconds for substantive replies. This repair does not add a local speech model or alter microphone permissions, output-device selection or Windows volume.

Structured evidence: data/validation/voice-task-repair-20261106.json. Supporting test logs are stored beside it with the voice-repair- prefix. Original changed files are backed up under backups/voice-repair-20261106.
