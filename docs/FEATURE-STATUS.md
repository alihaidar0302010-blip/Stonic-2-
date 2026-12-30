# Stonic 2 — feature implementation and validation

**Current build and validation:** Build **0.1.8** (`restored-workspace-20261124`). See [brain core notes](BRAIN-CORE-2026-11-07.md), [architecture audit](ARCHITECTURE-AUDIT-2026-11-06.md), [restoration progress](RESTORATION-PROGRESS.md), and recent reports under `data/validation/`. *(The previously referenced `RESTORATION-AUDIT-2026-11-24.md` is not present in this workspace.)* The category notes below record earlier restorations.

This is an independent, editable application. Original account entitlements,
Google sign-in, Stonic subscription services and the original updater have not
been transferred or bypassed. The installed original and preserved references
remain separate. The local application uses the owner's providers and accounts.

**An implemented connection is not a verified live service.** No provider key
was available during implementation. No real phone or WhatsApp account was
paired, no message was sent, and no face or microphone recording was collected.

| # | Feature now included | Validation and remaining setup |
|---|---|---|
| 1 | Original Pipecat/Gemini voice is the default, with original turn detection, interruptions, expressive TTS and character voices; its brain can use the selected ChatGPT/API model through a restricted local bridge. Earlier alternative voice modes remain in code. | Real Python startup/configuration and the Pipecat brain adapter passed an offline fixture check. Signaling, cancellation and credentials tested. Live listening/speech still need the owner’s Gemini key and microphone permission. See [Original voice](ORIGINAL-VOICE.md). |
| 2 | Offline Vosk wake detection, custom phrase, phonetic aliases, voice-session pause/resume and parent-process cleanup | Installed model and Python packages. Recognized a synthetic “Hey Sonic” WAV offline. Background microphone remains off until enabled. Custom-name accuracy is model dependent. |
| 3 | Opt-in foreground app/title/idle context, bounded proactive provider suggestions, timed reminders and native notifications | Privacy defaults and reminder storage tested. Actual foreground monitoring and proactive suggestions need explicit settings and a configured provider. No screenshots are collected by Awareness. |
| 4 | All nine recovered character presets, their personality and awareness text, human/core particle shapes, and editable name, personality, awareness behavior and voice gender | Selection and edits persist through the same character configuration. The live workspace, avatar, awareness engine and voice configuration read the active character. Original Aoede/Charon voice names are available through the recovered engine when the owner's Gemini account supports them. Other providers have their own voice catalogs. |
| 5 | Microphone/playback amplitude drives the recovered particle shaders; listening, thinking and speaking states update the avatar | WebGL rendering inspected. Actual speech synchronization requires a live audio session; it has not been certified against the original animation timing. |
| 6 | Four agents with individual model choices, enabled prompt skills, reviewed file/browser/terminal, local desktop control, workspace search, clipboard, notifications, skills, visuals and Node/Python plugin execution; Hermes shares these tools | File write approval and path boundaries were tested previously. Browser actions now cover the original navigation, snapshot, selector, form, tab, download, cookie/storage, emulation, screenshot/PDF and reviewed page-script workflows in a separate Edge profile. Live device operations still require a real desktop session. Stonic-hosted Hermes services, private plugins and account-dependent tools are not transferred. |
| 7 | Recovered SQLite memory engine: deduplication, evidence, audit history, pinning, automatic digest, semantic recall and reminders | Storage, recall, pinning, backup and reminders tested. Automatic extraction and semantic recall require opt-in and the owner's provider. Node 24 supplies SQLite FTS5 support. |
| 8 | Interactive script-enabled isolated visuals, disk-backed library, revisions, renaming, HTML export, native PNG/PDF export, trash and restore; reviewed agents can list, create and revise Visual Hub items | Persistence/revision/trash routes were exercised previously with a generated fixture. Real generation needs a provider. Native PNG/PDF export has not been exercised; original hosted designer tools are not included in the preserved renderer source. |
| 9 | Stonic Satellite panel plus the bundled full God’s Eye View console, its 28 layer modules, search, filters, camera controls, alerts, scenes and voice tools; Stonic stores provider keys securely and passes them to the local console at launch | Local God’s Eye keys are now managed through authenticated Stonic routes and applied by restarting the console. Provider calls, live feeds, quotas and map imagery require the relevant network access and optional keys. The separate World Monitor website remains an external service. |
| 10 | Restricted phone gateway, expiring QR pairing, desktop approval, hashed device credentials, revocation, chat and Realtime voice | Pairing, approval, chat and revocation tested with an isolated HTTP client. The HTTPS helper is installed. Actual phone calls need a user-started HTTPS gateway, keys and phone microphone permission. |
| 11 | Original Face Lock/PIN verification and lockout rules, local blink/sample enrollment, encrypted Windows storage and backend lock enforcement | Lock gate and backup PIN tested with synthetic vectors. DPAPI encryption round-trip passed. Face Landmarker and SFace loaded in the interface with camera off. Real enrollment and recognition remain for the owner. |
| 12 | Native Electron window, tray, floating companion, global shortcuts, foreground context, startup preference, signed update checks/downloads and clean shutdown | Native build starts and the interface reports native desktop connected. Update signature/tamper/archive verification tested with fixtures. Automatic update checks require an owner's signed release feed. No live update release has been published. |
| 13 | Local profile, independent ChatGPT account sign-in/model provider, own API provider, and recovered WhatsApp bridge using an independent session with authenticated local access and reviewed sending | Profile persistence and credential non-export tested. WhatsApp needs the owner's QR scan. Original Stonic cloud profile, private accounts and every original integration are not cloned. |
| 14 | Unified feature settings, setup states, agent approvals, memory evidence, security management, remote pairing, library and desktop controls | Settings screens inspected and controls are wired. Only the supplied main-screen design has a visual reference; every original menu/dialog is not an exact visual duplicate. |

## Run and setup

The **agents** tab above Visual Hub also loads the original bundled Agent Town office and controls. Tasks from its four workers use the same executor and approval flow. See [Original Agent Town](ORIGINAL-AGENT-TOWN.md) for the exact connection and remaining provider differences.

1. Open **Start Stonic 2.cmd** for the native application. Browser-only mode is
   available through **Start Stonic 2 Browser.cmd** on port 9132.
2. Open **SETTING → Profile & data → AI provider → ChatGPT account**, continue
   in your browser, then load and select a model. Stonic owns its encrypted
   session. Its optional bundled Hermes task engine uses that selected Stonic
   provider through the local adapter; Hermes has no separate settings window.
   See [ChatGPT provider setup](CHATGPT-PROVIDER.md). The separate API-key
   option remains available and is stored in the local encrypted provider vault.
3. Open **Live voice** to choose Realtime or compatible voice. For original
   speech behavior, choose **Original voice engine setup** and enter the owner's
   Gemini and brain-provider settings there. Do not put keys into project files.
4. Enable wake word, Awareness, remote sharing, face enrollment and account
   pairing individually when ready. They are not enabled by default.
5. Select a folder in **Agents & tools**. Review each proposed command or file
   action before it executes.

Native shortcuts: Ctrl+Alt+Space toggles voice, Ctrl+Alt+S opens the window,
Ctrl+Alt+F toggles the companion, Ctrl+Alt+Escape requests emergency stop.
Closing the main window now quits Stonic and stops its local services cleanly.

## Project layout

`frontend/` contains the editable interface, `backend/` the local services,
`desktop/` the native host, `features/` recovered reusable runtime sources,
`extensions/` the independent Node/wake/tunnel dependencies, `tests/` validation,
and `data/` the owner's workspace. `reference/` and `runtime/desktop/` preserve the
installed original and are not the executable source of the independent UI.

Back up `data/` with the application closed. Native identity/window state is in
`data/desktop`; workspace JSON, feature data, encrypted security records and the
memory database are in `data/workspace`. Existing user data is preserved during
the code update. Exported HTML should be treated as active code when opened
outside the application's isolated visual frame.

## Sources and runtime notes

- Realtime protocol: https://developers.openai.com/api/docs/guides/voice-webrtc?voice-api=realtime
- Realtime lifecycle: https://developers.openai.com/api/reference/resources/realtime/subresources/calls/methods/hangup
- Vosk model and license: https://alphacephei.com/vosk/models
- Public World Monitor: https://www.worldmonitor.app/dashboard
- Temporary phone gateway: https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/
- Electron runtime: https://github.com/electron/electron/releases/tag/v45.0.0

The original Node 22.11 SQLite build lacks FTS5. The independent app ships its own
Node 24 executable in `extensions/` without altering that preserved runtime.
Electron 45 was downloaded from its official release and checked against the
checksum in the pinned npm package. The Cloudflare helper was checked against
the publisher's release digest. The ExcelJS UUID dependency is overridden with
a compatible fixed version; the dependency audit reports no known findings.

## Additional local restoration

Setup, narrated tours, remaining settings, double clap, awareness history, original character feedback, companion controls and visual version management are described with validation limits in [RESTORATION-PROGRESS.md](RESTORATION-PROGRESS.md).

## Original screen source

Settings, onboarding and Characters now mount actual preserved 3.1.19 components. See [ORIGINAL-UI-3.1.19.md](ORIGINAL-UI-3.1.19.md) for exact source hashes, backend adaptations and remaining UI work. Earlier independently recreated screens remain under Advanced controls.
