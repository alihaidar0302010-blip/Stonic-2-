# Stonic local workspace

An editable, independent workspace using your own OpenAI-compatible API. The homepage now follows the user-supplied October 27 screenshot: female particle avatar, Memory/Skills/Character/Setting circuits, Sat-Link, Visual Hub, and Voice panel. The recovered original application is preserved separately. This copy opens directly to its workspace.

## Run this copy

Open `Start-Workspace.cmd`, or install Node.js 22 or newer and run:

```text
npm ci --ignore-scripts
npm start
```

Open http://127.0.0.1:9130. Keep the local server running while using the app. `Start-Stonic.cmd` launches the separate recovered original desktop application with its normal account checks.

## Connect your AI

1. Open **SETTING → AI provider**.
2. Choose OpenAI, OpenRouter, Groq, or a compatible custom endpoint.
3. Enter your own API key in the password field and choose or type a model ID. **Load models** lists models available to that account.
4. Apply the settings, then send a message in **AGENT** or assign a task to Alice, Bob, Carol, or Dave.

The key stays in local server memory. It is excluded from saved settings, backups, browser storage and exports. Enter it again after restarting the server. Changing the API base URL forgets the previous provider's key. Never paste your key into a chat message.

Enabled skills and personality instructions accompany model requests. Notes and memory sharing are off by default; enable either explicitly in provider settings. An attachment is uploaded to the selected provider only when you press Send. Desktop tasks send screenshots only after you approve a task in the desktop task dialog.

## Features and practical limits

| Feature | Current behavior |
| --- | --- |
| AI chat | Real provider requests, conversation history, cancellation, copy, local read-aloud, token usage, file/image input. Requires a valid key and supported model. |
| Notes | Create, edit, export, move to trash and restore. Saved to disk. |
| Memory | Create, edit, search, trash and restore; optional model context. |
| Skills / Soul | Editable instructions and assistant personality used in requests. |
| Workspace tools | Model can search enabled context and propose notes/memories. User approval is required before a proposal is saved. |
| Particle avatar | Recovered standalone geometry worker and WebGL shaders with female, male and core shapes. Choose in Character; the status reflects actual microphone recording. |
| Visual Hub | Generates self-contained visual pages through your provider, displays them in a sandbox without scripts or remote resources, and keeps a local browser library. |
| Agent Town | Available from Profile → Agent Town. Actual local tile map and animated characters. Click to walk, drag to pan, scroll to zoom, or focus the room and use arrow/WASD keys. |
| Agent tasks | Four independent task slots with real model output, status, cancellation and persisted results. Agents do not have web browsing or desktop authority through ordinary task prompts. |
| Voice | Local microphone recording; separate Transcribe action using the provider's audio endpoint; editable transcript; local system voices for playback. Requires browser permission and a compatible transcription model. |
| Camera / screen | Permission-based local preview. Capture a frame, review the attachment, then Send to share it with the model. |
| Documents | Reads text, Markdown, CSV, JSON, PDF, DOCX and XLSX. Up to 10 MB per file, three attachments per message; extracted text is bounded. No OCR for scanned PDFs. |
| Gesture | Local MediaPipe model. Thumbs up selects the next room character, victory opens Agent, open palm requests desktop Stop. Camera permission required. This is a small set of in-app gestures. |
| Profile / top bar | Character, provider setup, camera/screen preview, voice controls and data recovery. Manage Billing opens your own provider settings. Awareness controls local task-completion alerts. |
| Map / news | Rotatable night Earth globe with current USGS earthquake markers; 2D OpenStreetMap; NASA RSS headlines. These public feeds need internet. |
| Appearance | Theme, particle animation and full screen. |
| Desktop control | Approval-based bridge to the recovered Windows computer runtime using your provider's planner and grounding models. Stop control is available. Runtime imports were verified; actual desktop/model actions still need compatible models and your credentials. |
| Data | Local disk persistence, automatic previous-file backup, JSON export and recoverable trash, including archived chats. |

This is not a complete reimplementation of Stonic's hosted services. Original Google/WhatsApp account integrations, hosted subscription services, background wake word, and unrestricted computer gestures are not connected. The original React/TypeScript component source was not shipped; the original renderer is a compiled build. The attached screenshot is the visual reference. Runtime text, live map events, headlines, library contents, and listening state depend on actual local activity. This independent app's implementation and some behavior still differ from the original hosted application.

## Data and files

- `demo/dist/`: editable interface, interactive room and gesture controls.
- `server/`: local persistence, provider calls, document parser and desktop bridge.
- `data/workspace/workspace.json`: private local workspace data (excluded from distributable archives).
- `data/workspace/workspace.backup.json`: previous saved data snapshot. Stop the server before manually restoring a backup.
- `source/`: 293 non-vendor original application files, preserved with hashes in `ui-source-manifest.json`.
- `features/`: recovered local sidecar sources, used by the optional desktop bridge.
- `desktop/`: full recovered original installation and Windows runtimes, available on this computer and excluded from the smaller downloadable archive.
- `test/`: isolated provider fixtures and automated checks; no real API keys or paid calls.

The desktop bridge needs the recovered runtime in `desktop/resources/computer-runtime`, or an existing Stonic installation in the usual Windows location. Its bootstrap handles long Windows module paths without changing OS settings. The browser workspace works without that optional runtime.

The original renderer is available separately at `/recovered-ui/`. Its authentication, subscription checks and cloud clients are unchanged. No account tokens, databases or saved credentials were copied from the original installation.

## Verification

```text
npm run check
npm test
```

Checks cover local API access protection, key exclusion, persistence and trash recovery, opt-in context, chat/tool proposals, first-response cancellation, agent output, file parsing, transcription request shape, provider error redaction, and desktop startup cancellation using a mock process. Browser checks used an isolated mock provider for actual rendered chat, approved notes, persistence and completed task updates. Local gesture model initialization and desktop library imports passed. Real paid API calls, microphone/camera permissions and live desktop actions were not exercised.

Provider request format follows the official [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) and [audio transcription](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create) contracts. Local gesture setup follows [MediaPipe's web guide](https://developers.google.com/edge/mediapipe/solutions/vision/gesture_recognizer/web_js).

## Provenance

Original application materials were recovered from the cached Stonic 3.1.19 installer and verified against recorded SHA-256 integrity metadata. Original license metadata remains in `source/package.json`; this copy does not add a new license to those materials. Vendor notices are included for the locally used MediaPipe module. The downloadable archive excludes the large original desktop installation, dependencies, user data, logs and credentials; run `npm ci --ignore-scripts` after extracting it.

## Current visual reference

`references/latest/target.png` is the user-supplied screenshot. The official download page and update feed identify 3.1.19; the public interface screenshots display 3.1.17. The local graphics worker and shaders are from the recovered 3.1.19 package. Latest layout changes are in `demo/dist/latest.css` and `latest.js`. Earth texture source: https://github.com/vasturiano/three-globe/blob/master/example/img/earth-night.jpg. Earthquake feed: https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson.
