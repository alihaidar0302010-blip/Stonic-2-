# Project structure

- Start Stonic 2.cmd — main native launcher
- Start Stonic 2 Desktop.cmd — Electron launcher
- Start Stonic 2 Browser.cmd — browser-only launcher
- package.json / package-lock.json — exact dependencies and commands
- preview.cjs — local HTTP host
- frontend/ — editable interface, feature settings, live voice, local face recognition, particles, SAT-LINK host, Agent Town, gestures, companion and remote phone UI
- backend/ — persistent workspace, feature APIs, reviewed agent tools, original memory integration, Face Lock, encrypted storage, voice/wake sidecars, phone gateway, WhatsApp and document parsing
- backend/providers/ — independent ChatGPT OAuth registration, encrypted accounts, token renewal and Responses adapter
- backend/catalog/ — recovered original character and awareness presets
- desktop/ — native windows, tray, hotkeys, notifications, preload and signed updates
- features/ — reusable recovered runtime sources/plugins and the pinned God’s Eye View full repository
- extensions/ — independent Node, Vosk and gateway dependencies
- tests/ — isolated verification and generated audio fixture
- tools/ — setup, syntax checks and update signing
- docs/ — setup, feature status, God’s Eye View integration and verification
- data/ — private user data; preserve during updates
- reference/ — preserved original sources, assets and visual references
- runtime/desktop/ — preserved original desktop/runtime files
- node_modules/ — independent app dependencies
- archive/ — previous-build/source backups

The independent native entry is desktop/main.cjs; its local service starts from preview.cjs. The original executable has its own launcher under tools/ and retains its normal account requirements.

Local restorations are tracked in docs/RESTORATION-PROGRESS.md. frontend/restoration.js and restoration.css provide setup, tours, camera tests and library enhancements; backend/restoration.cjs adapts the recovered awareness timeline, and backend/clap_detector.py handles offline double clap.

Actual 3.1.19 screen mounting: backend/original-ui.cjs verifies the preserved renderer and stylesheet; frontend/original-ui.js hosts the original screens; frontend/original-bridge.js connects original UI commands to local services. See docs/ORIGINAL-UI-3.1.19.md.

Available audit and validation records: [BRAIN-CORE-2026-11-07.md](docs/BRAIN-CORE-2026-11-07.md), [ARCHITECTURE-AUDIT-2026-11-06.md](docs/ARCHITECTURE-AUDIT-2026-11-06.md), [RESTORATION-PROGRESS.md](docs/RESTORATION-PROGRESS.md), and local validation outputs under `data/validation/`. *(The previously referenced `docs/RESTORATION-AUDIT-2026-11-24.md` is not present in this workspace.)*

Additional local modules: `backend/notes-folders.cjs` provides explicit note-folder imports; `project-memory.cjs` approved project context; `workspace-backups.cjs` checked recovery copies; `offline-speech.cjs` / `whisper-local.cjs` local listening and speech; `image-text.cjs` local OCR; and `hermes-management.cjs` reviewed MCP configuration. The corresponding settings stay in the original settings content pane.
