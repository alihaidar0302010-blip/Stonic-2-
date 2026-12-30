# Stonic 2: storage, brain, tasks, voice and interface audit

> **Historical snapshot:** Audited on 6 November 2026 against build `0.1.5` / `voice-task-repair-20261106`. The workspace is now on build `0.1.8` / `restored-workspace-20261124`; see [BRAIN-CORE-2026-11-07.md](BRAIN-CORE-2026-11-07.md) and `data/validation/` for newer changes and checks.

Inspected 6 November 2026. Project: `D:\Stonic 2`. Running build: 0.1.5 / `voice-task-repair-20261106`; preserved renderer: 3.1.19; bundled Hermes: 0.17.0.

## Finding

The current app has several separate execution and history paths. Its saved selection says Hermes, while offline tasks actually use Stonic's custom runner. The local model supplies inference; it does not make Hermes's memory, tools, sessions or integrations active by itself.

The intended architecture is Stonic as the interface and voice experience, Hermes as the shared agent engine, and the local model as its default inference provider. The current build only partially implements that arrangement.

## What was checked

- Read the current chat, task, provider, memory, voice, settings and desktop entry points, rather than relying on old restoration notes.
- Read live, authenticated status and private-storage **metadata**. No keys, tokens or private transcript contents are included in this report.
- Ran an isolated local server with a temporary profile, a fixture brain and external provider requests blocked. Tested real HTTP routes for chat saving, voice transcript saving, engine selection and task review gating.
- Reviewed the isolated browser audit of the actual restored interface, including the main settings footer, the root-page Review notification and revision Preview.
- Inspected bundled Hermes source and original plugins. Static tool registration counts describe source availability, not configured or successfully tested integrations.
- Did not approve tools, send messages, place calls, use the live microphone, stop the user's pending task, restart the app or change the live engine during this inspection.

## 1. Where information is stored

All paths below are relative to `D:\Stonic 2\data\workspace` unless stated otherwise.

| Information | Storage | Actual handling |
| --- | --- | --- |
| Typed chats, notes, legacy manual memories, checklist, links, general AI settings | `workspace.json` | Plain JSON. Typed user and assistant messages are saved. Saves are serialized, use a temporary file and rename, and retain the previous `workspace.backup.json`. |
| Feature settings, character/profile values, task runs and tool histories, visual documents and revisions, device records | `features.json` | Plain JSON, separate from chat storage. Task records hold prompt, status, proposed actions, tool results and completion/error information. |
| Recovered Memory Core | `memory-core/memory.db`, WAL/SHM and `memory-core/backups` | SQLite, not encrypted. Contains turns, sessions, memories, evidence, reminders/intentions and maintenance records. Recognized secrets are redacted before Memory Core writes; this is separate from plaintext chat/task history storage. |
| Provider keys | `provider-secrets.enc` | Windows DPAPI encrypted for the current Windows user. Separate from ordinary settings. Moving the project between disks does not require clearing these keys. |
| ChatGPT account credentials, when present | `security/chatgpt-accounts.enc` | Separate encrypted store; host registration metadata is separate. Its existence/configuration is not proof that the account can currently complete a request. |
| Voice choices and tuning | `original-voice-profile.json`, `original-voice-settings.toml` | Model IDs, voices, pauses and related settings. Provider keys are loaded separately and supplied to the engine. |
| Reusable Stonic skills | `skills/custom/<id>/SKILL.md`, supporting resources and state files | Editable local files. Stonic scans them and passes enabled instructions into relevant paths. Deleted/failed imports can be moved to skill trash. |
| Hermes's separate home | `hermes-agent/` | Stonic uses this instead of the PC's normal Hermes home. The audited home contained SOUL.md and runtime directories, but no `state.db` or populated persistent session history. Installed standalone Hermes configuration is not automatically inherited. |
| WhatsApp sessions, if connected | `integrations/whatsapp/session/`, cache directories | Managed by the reused WhatsApp bridge. These session files are separate from the provider-key vault. No WhatsApp action was tested. |
| Face Lock, if configured | `security/face_lock.json` | The manager uses the Windows-encrypted store for face descriptors/PIN state. No enrollment or unlock change was made. |
| Phone pairing | Device records in `features.json`; pending pairing in process memory | Saved device tokens are represented by hashes. Pairing secrets and pending requests expire. |
| Layout preferences | Browser local storage | Selected chat ID, panel widths and some interface preferences; not the main durable chat database. |

Observed metadata: 1 saved chat, 26 saved task records, no Stonic skill entries, no legacy manual memory entries. All 26 task records lacked a chat ID. This does **not** mean Memory Core is empty: it has its own database.

Sources: `backend/workspace.cjs:49`, `:71`; `backend/feature-suite.cjs:60`; `backend/memory-core.cjs:5`; `backend/memory/db.js`; `backend/memory/store.js:134`; `backend/provider-secrets.cjs:46`; `backend/secure-store.cjs`; `backend/providers/chatgpt.cjs:17`; `backend/skill-folders.cjs:6`; `backend/integrations.cjs:6`; `backend/facelock-manager.cjs:27`; `backend/remote.cjs:42`.

## 2. Typed conversation and context

Current route:

```mermaid
flowchart LR
  UI[Stonic composer] --> Chat[Chat endpoint]
  Chat --> Save[Save typed message]
  Save --> Route[Command and intent router]
  Route --> Builtin[Navigation, quiet mode, reminders, task status]
  Route --> Model[Local Qwen conversation]
  Route --> Task[Stonic custom task runner]
  Model --> Reply[Save assistant answer and display/speak]
  Task --> Review[Proposed action and user review]
  Review --> Result[Tool result and task status]
```

The normal chat route saves both sides in `workspace.json`. It starts with recent typed turns and optional recalled reference data. Offline generation uses Qwen3 1.7B Q4_K_M with a 2,048-token context and three CPU threads; generation is serialized with a bounded queue.

Important differences between paths:

- Ordinary offline conversation uses only the first 240 characters of the character/system prompt. The complete shared assistant-context builder is used elsewhere; it is not applied uniformly to this branch.
- Spoken offline replies keep the latest four turns, shorten older messages to 240 characters and the latest message to 800, limit recalled facts to 240 characters, and use at most 96 output tokens.
- Typed replies use the configured output budget, currently 160 tokens, with larger reference limits. Both still face the model's total context limit.
- Notes and memory are separate resources. A saved note is not automatically present in every model prompt; note search checks its sharing setting.
- Very small context and output limits help CPU responsiveness but can remove details needed for continuity or a complex task. They are not a substitute for session management and retrieval.

Sources: `backend/workspace.cjs:197`; `backend/feature-suite.cjs:146`, `:159`, `:184`; `backend/local-brain.cjs`; `backend/assistant-context.cjs`.

## 3. Memory gap confirmed by local testing

Saved settings have `autoMemory: true` and `shareMemory: true`. However, `feature-suite.cjs:142` overrides automatic memory capture and semantic recall to false whenever offline mode is active. `memory-core.cjs:21` then refuses to append turns.

Voice history is buffered in browser/Python memory during the call. The browser attempts to submit it when the call ends. The transcript endpoint only invokes `memory.append`; it does not save voice turns into the durable chat record. The request is not awaited during cleanup and its error is ignored.

The isolated test submitted a unique user/assistant voice pair with offline mode and automatic memory enabled. The endpoint returned success, but added **zero** Memory Core turns and did not update the saved chat. Typed user/assistant messages did save correctly in the same test.

Consequences: a visible voice transcript does not prove durable storage; a voice-only session can lose continuity after closing/reloading; and the automatic-memory toggle does not describe effective offline behavior. Explicit saved memories and reminders use separate methods and can still work.

Sources: `backend/feature-suite.cjs:142`, `:433`; `backend/memory-core.cjs:20`; `frontend/live-voice.js:9`, `:60`, `:69`; `frontend/original-workspace.js:90`.

## 4. How tasks actually run

Task states are queued, running, awaiting approval, and then done/error/stopped/interrupted. The reviewed tool pipeline publishes a proposed action and installs its decision resolver before the notification. An action executes after approval; its real result is recorded in tool history. On restart, unfinished work is marked interrupted rather than silently reported complete.

The audited API exposes 46 tool definitions: 30 Stonic definitions plus 16 Scrapling definitions. Definition availability does not establish that every provider or integration is connected. Browser/web actions require internet; computer vision requires its configured provider; enabled plugins need valid local paths and dependencies.

Offline mode forces `taskEngine: 'stonic'` even when the saved value is `hermes`. The isolated test selected Hermes and requested “List files”. It created a **Stonic** task proposing `list_files`, with zero actions executed while awaiting review. The test then cancelled its own task without approving it.

The custom runner has a 16-step limit and allows one active offline task. A task waiting for approval still occupies that slot. Starting another task currently throws an active-task error, which is not consistently turned into a clear spoken explanation.

Task completion updates are appended to a saved chat only when the run has a valid chat ID. All existing saved runs in the audited profile are unbound, so they cannot provide reliable per-conversation continuity without repair.

Sources: `backend/feature-suite.cjs:87`, `:147`, `:151`; `backend/agent-tools.cjs:215`, `:231`, `:247`; `backend/assistant-tools.cjs`; `backend/local-tool-planner.cjs`.

## 5. What Hermes currently supplies—and what is disconnected

The bundled source reports Hermes **0.17.0**. Its current availability indicator checks that Python, source, site-packages and the worker paths exist. It does not prove a running agent, valid provider connection or working MCP servers.

The task adapter can invoke Hermes's `AIAgent` loop in its online path. However, the worker:

- Replaces native `get_tool_definitions` with an empty catalog.
- Supplies Stonic's tool definitions and replaces the tool executor with Stonic's reviewed bridge.
- Sets `skip_memory=True` and `skip_context_files=True`.
- Does not supply a shared persistent Hermes SessionDB.

This preserves Stonic review controls, but it does not expose the full native Hermes experience the user requested. Offline tasks bypass even this adapted Hermes loop.

Reusable code is present: files, terminal, browser/CDP, web research, memory, session search, skills management, delegation, code execution, cron, todo/projects, vision, speech, MCP and provider-dependent integrations. Static inspection found 71 registration call sites in top-level tool modules; some tool names/toolsets are generated dynamically, so this is **not** a runtime-ready tool count.

Original Stonic plugins are also present under `runtime/desktop/resources/hermes-plugins`: `stonic`, `stonic-computer`, and `stonic-memory`. The memory plugin expects an authenticated loopback bridge using `STONIC_BRIDGE_URL` and `STONIC_BRIDGE_KEY`. A recovered Memory Core bridge handler exists in `backend/memory/bridge.js`, but the inspected current app entry points do not mount it or provide those variables to the task worker.

MCP code and optional templates exist, but the current Stonic task adapter does not surface the native catalog or automatically load the user's standalone Hermes configuration. Apps, MCPs, skills, readiness and memory need actual runtime connections and individual checks, not extra menu labels.

Sources: `backend/hermes-task-engine.cjs:25`, `:164`; `backend/hermes-task-worker.py:67`; `runtime/desktop/resources/hermes-runtime/src/hermes_cli/__init__.py:17`; `.../tools/registry.py`; `.../tools/mcp_tool.py`; `.../hermes_state.py`; `runtime/desktop/resources/hermes-plugins/stonic-memory/__init__.py:279`; `backend/memory/bridge.js:62`.

## 6. Voice handling

The current **Original Stonic** call uses this chain:

```mermaid
flowchart LR
  Mic[Microphone with browser echo/noise controls] --> RTC[WebRTC]
  RTC --> STT[Gemini live transcription]
  STT --> Turn[Silero VAD, Smart Turn and speech-confirmed interruption]
  Turn --> Bridge[Private Stonic brain bridge]
  Bridge --> Brain[Stonic router and local Qwen]
  Brain --> TTS[Gemini speech synthesis]
  TTS --> Speaker[WebRTC audio and avatar levels]
```

Current listening is **Gemini**, not local Whisper. Selecting the offline brain changes the answering model; it does not make this listening/speaking chain offline. The runtime snapshot had a Gemini opening-handshake timeout. That establishes a connection failure at that time, not a completed diagnosis of all microphone or mid-answer problems.

Other voice paths are separate:

- Compatible voice records/transcribes a turn, requests an answer and synthesizes it.
- Hermes voice currently wraps the bundled **Edge TTS** provider. It requires internet, though it does not need an API key. It is a speech adapter, not the full Hermes voice conversation/session interface.
- ElevenLabs is another configured synthesis path.
- Typed answer speech and an active Original Stonic call do not always use the same route: typed speech started inside a call is directed through the original speech endpoint.

There are existing speech-confirmed interruption guards and queued-audio handling in the recovered pipeline. They must be verified with controlled room-noise and interruption tests before claiming the user's cut-offs are fully resolved. This inspection did not use the live microphone.

The reviewed original pipeline does not record raw microphone audio to disk. Temporary synthesized MP3 output is used by the Hermes TTS adapter and cleaned up. Transcripts, task logs, provider behavior and other explicitly enabled integrations have their own storage rules above.

Sources: `frontend/live-voice.js`; `backend/original-voice.cjs:50`; `backend/voice-brain-bridge.cjs`; `features/voice/stonic_voice/pipeline.py`; `.../ears.py`; `.../turns.py`; `.../interruption.py`; `.../tts_gemini.py`; `frontend/chat-speech.js:72`; `backend/hermes-voice.cjs`; `backend/hermes-voice-worker.py`.

## 7. Interface failures reproduced

| Check | Observed result | Cause in inspected code |
| --- | --- | --- |
| Main settings Save & Apply | Changed local output length to 96; saved value stayed 160. | The original footer saves its original form rather than the added inline section's form. |
| Anonymous buttons in added settings | Revision Preview was visible but opened no preview. | Added settings are copied as HTML into the original pane. Controls without an ID/usable data attribute lose their source handler mapping. |
| Review notification | Root-page Review did not focus/reveal the approval control. | The existing click interception is installed inside the workspace iframe; the actual notification button is outside it. |
| Apparent second chat | One real textarea, plus four task cards in the isolated fixture. | A second scrolling task-results area includes old unbound completed runs in every chat. |
| Visual library display | Preview could target an unseen legacy hub. | The feature helper renders into the old root scene instead of the active original Visual Hub. |
| Settings inventory | 25 entries were present, including Hermes Agent, Voice engine and Setup & tutorials. | Presence alone did not establish working save/actions. The audit did not validate every provider-dependent button. |

The interface is layered: original renderer iframe, Stonic workspace replacement, and copied advanced-settings content. That helps preserve the original appearance but currently creates inconsistent event ownership and hidden legacy targets.

Sources: `frontend/original-ui.js:32`, `:77`; `frontend/features.js:316`, `:381`, `:385`; `frontend/original-workspace.js:73`; `frontend/original-task-controls.js:9`; isolated browser evidence.

## 8. Routing failures reproduced

- “Did you finish school?” and “Have you done yoga today?” were interpreted as requests for an unrelated task's progress.
- “Open a review of this book” and “Show a movie review” were interpreted as requests to open the pending tool review.
- “I remember my grandmother”, “Today I read a book” and “What did you create yesterday?” were all classified as action requests.
- “Open YouTube” lacks a direct friendly-site mapping in the inspected planner; it relies on model selection/argument generation. This is a code gap, not evidence that YouTube itself is inaccessible.
- Local awareness events use source `local`, while the speech listener accepts only `gemini`, so local awareness speech can be silently discarded.

These deterministic routing errors are independent of model intelligence and should be fixed before changing models or adding more integrations.

Sources: `backend/task-dialogue.cjs`; `backend/local-tool-planner.cjs:24`, `:61`; `backend/original-awareness.cjs`; `frontend/original-awareness-speech.js`.

## 9. Repair order and completion criteria

1. **Repair interface event ownership.** Route visible controls and the main Save & Apply to the active section; make the real root Review reveal the proposed action. Test clicks and saved values in the actual restored interface.
2. **Unify conversation identity and durable history.** Voice and typed input need the same chat/session association. Save final voice turns incrementally and distinguish transcript storage from optional model-based memory digestion. Test reload/reconnect and failure recovery.
3. **Make engine settings truthful.** Show selected and effective engines accurately. Remove the hidden offline Hermes bypass only when the actual Hermes loop, cancellation, local provider bridge and reviews pass tests.
4. **Connect Hermes capabilities through reviewed adapters.** Reuse its registry, skills and session management; connect the existing Memory Core plugin/bridge. Expose MCP/app readiness from real checks. Keep the local model's prompt compact through capability discovery rather than injecting every tool schema at once.
5. **Tighten command routing and task continuity.** Match explicit requests, map common sites, associate tasks with chats, show current review status and speak useful busy/error messages. Test English, Hindi and Urdu cases and ordinary statements that must not trigger actions.
6. **Verify voice as its own system.** Measure end-of-turn, first-token and first-audio delays separately; test silence/noise, interruptions, long answers and connection recovery. A completely offline voice experience additionally needs an actually connected local transcription and synthesis path.

Acceptance means a voice or typed task uses the same durable session and intended engine, displays the real proposed action, survives review/reload without duplication, and reports verified results. It does not mean every external service is connected merely because its source is bundled.

## Evidence and change status

- `data/validation/architecture-audit-20261106.json`: isolated HTTP/storage and routing results.
- `data/validation/architecture-ui-audit-20261106.json`: summarized isolated browser results.
- `data/validation/hermes-source-inventory-20261106.json`: static bundled-source inventory.

The isolated audit reproduced the gaps above. No live backend rewiring, credential change or desktop restart was made for this inspection. A partial UI repair exists in a temporary staging directory; it is not installed or represented here as a completed fix. The report distinguishes current source behavior, reproduced failures and work still required.
