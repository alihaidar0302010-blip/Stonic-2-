# Hermes task engine in Stonic

Stonic can use the bundled Hermes Agent runtime (`runtime/desktop/resources/hermes-runtime`, currently 0.17.0) as its task loop. The runtime is based on [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent); its MIT notice is included beside the bundled runtime in `runtime/desktop/resources/hermes-runtime/LICENSE`.

## Runtime flow

1. The user chooses **Hermes Agent** in **Settings → AI Engine → Task engine**.
2. Stonic starts the bundled Python runtime for that task and points it at a temporary provider endpoint on `127.0.0.1`.
3. Hermes sends model requests through that endpoint. Stonic forwards them through the currently selected Stonic task provider and model.
4. Hermes can request only the tools that Stonic exposes for the task. Stonic shows each tool and its arguments in the existing review card; execution still uses Stonic's workspace boundaries, file backups, terminal review, and computer-control approval.
5. Stonic memory and workspace skill context are added by the existing assistant-context layer. Hermes' separate memory store is disabled for task turns, so Stonic remains the shared memory source. Reviewed Hermes tool calls can list/read/save shared skills and create/revise Visual Hub entries.
6. The browser tool uses an isolated persistent Edge profile and covers the recovered browser navigation, interaction, inspection, tab, cookie/storage, download, capture, emulation, and page-script actions. Desktop operations remain behind the same approval card.

The temporary endpoint uses a random per-task bearer token and listens only on loopback. The provider key or account token stays in Stonic's provider layer and is not written to the Hermes home directory. Hermes runtime settings are supplied by Stonic; Hermes has no separate UI window in this integration.

## Scope of this slice

This integrates Hermes for task planning, tool calls, and task responses. Stonic continues to own chat, character settings, memory, voice, and the main interface. Typed replies follow the selected speech engine, including Hermes. Selecting Hermes for live speech uses Stonic's compatible microphone/VAD and configured transcription path, with Hermes TTS for replies; the default Original Stonic mode still uses Pipecat/Gemini. Hermes skills are saved into Stonic's shared skill store instead of creating a second memory/skill database or a separate Hermes settings window. Hermes' terminal recorder shortcut is not exposed as a second recorder UI.
