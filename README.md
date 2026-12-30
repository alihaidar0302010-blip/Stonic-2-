# Stonic 2

An editable Windows desktop assistant built around the saved Stonic 3.1.19 interface, with local conversation, reviewed task tools, and optional online providers. Build **0.1.8** uses revision **`restored-workspace-20261124`**. See the [brain core notes](docs/BRAIN-CORE-2026-11-07.md), [architecture audit](docs/ARCHITECTURE-AUDIT-2026-11-06.md), [restoration progress](docs/RESTORATION-PROGRESS.md), and latest JSON reports under `data/validation/` for verified behavior, test evidence, and remaining setup requirements. *(Note: the previously referenced `docs/RESTORATION-AUDIT-2026-11-24.md` is not present in this workspace.)*

**Run:** double-click **Start Stonic 2.cmd**. Open **SETTING** to configure Stonic in its existing settings pane:

- **Offline brain:** choose local conversation, CPU use, and reply length.
- **Voice engine:** select local speech or configure Gemini, ElevenLabs, and other available speech options. Offline brain and offline voice are separate selections.
- **Hermes Agent:** select the task engine and manage skills and reviewed MCP connections.
- **Memory:** manage approved memory and project context, and explicitly import note folders.
- **Data & backups:** create and verify local recovery points and prepare a restore for the next startup.

Local conversation and local speech do not need an API key. Online tools, cloud voices, external integrations, and configured vision still need their respective connections. The saved renderer is the newest locally available reference; private hosted services and exact behavior from unavailable releases are not claimed as restored.

Preserve `data/` during updates. Provider credentials remain encrypted for this Windows account; never paste them into project files or messages. See [ChatGPT setup](docs/CHATGPT-PROVIDER.md), [original voice setup](docs/ORIGINAL-VOICE.md), and [project structure](PROJECT-STRUCTURE.md) for the corresponding details.

## Local checks

- `npm run verify:all` runs the complete local verification sequence, including real offline inference and reviewed actions in disposable folders. It uses generated audio and provider fixtures; it does not activate the owner’s microphone or camera.
- `npm run check` checks JavaScript syntax.
- `npm test` runs isolated regression tests.

The app requires Windows and the included Node and Electron runtimes. Preserve `data/` and recovery points. Original source snapshots remain separate under `reference/` and `runtime/desktop/`.
