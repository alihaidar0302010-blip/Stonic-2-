# Stonic 2

An editable Windows desktop assistant built around the saved Stonic 3.1.19 interface, with local conversation, reviewed task tools, and optional online providers. Build **0.1.8** uses revision **`restored-workspace-20261124`**. See the [brain core notes](docs/BRAIN-CORE-2026-11-07.md), [architecture audit](docs/ARCHITECTURE-AUDIT-2026-11-06.md), and [restoration progress](docs/RESTORATION-PROGRESS.md) for behavior, setup requirements, and verification notes. Locally generated validation reports under `data/` are private and are not part of the public clone. *(Note: the previously referenced `docs/RESTORATION-AUDIT-2026-11-24.md` is not present in this workspace.)*

Open **SETTING** to configure Stonic in its existing settings pane:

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

## Windows 10 installation

Use a 64-bit Windows 10 or newer PC with Git for Windows, Node.js 24.14.x, and npm. This Node version satisfies both the root app and God’s Eye View lockfile.

Allow at least 8 GB of free disk space for dependencies, temporary release downloads, and extraction.

1. Clone the repository and install the locked Node dependencies for Stonic and God’s Eye View:

   ```powershell
   git clone https://github.com/alihaidar0302010-blip/Stonic-2-.git
   cd Stonic-2-
   npm ci
   npm ci --prefix .\features\gods-eye-view
   ```

2. Download and install the required desktop runtime and recovered original UI assets:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\Install-Project-Runtime.ps1
   ```

   The installer downloads the pinned public GitHub Release assets, verifies each SHA-256 checksum and the recovered renderer hashes, then installs them only when the destination folders are absent. It refuses to overwrite an existing or partial runtime. The release contains the Windows runtime, `reference/original/dist/`, and runtime license notices. Regenerable Python bytecode caches are omitted. Personal `data/`, `archive/`, `backups/`, credentials, databases, browser profiles, and logs are not published.

   The bundled proprietary PowerPoint skill is intentionally omitted from the public runtime package because its included license prohibits redistribution. The original local runtime is left unchanged. See [runtime third-party notices](THIRD-PARTY-RUNTIME-NOTICES.md).

3. Prepare the local desktop and offline wake-word dependencies:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File ".\tools\Setup local features.ps1"
   ```

   This copies the installed Node 24 runtime required by desktop startup, installs the pinned Vosk and sounddevice packages, and downloads the English wake-word model. It also downloads Cloudflare’s optional phone-gateway helper. It does not enable microphone access or start a public tunnel.

4. Start Stonic by double-clicking **Start Stonic 2.cmd**, or run `npm run desktop`. For the browser workspace, run `npm start`.

5. Configure provider keys and local preferences on this PC. Private `data/` and credentials are intentionally not published; they are not required to clone the code, but account-specific features must be configured again.

To validate the clone, run `npm run check` and `npm test`. `npm run verify:all` additionally requires the downloaded runtime.

The app requires Windows and the Node/Electron dependencies installed by `npm ci`. Preserve `data/` and local recovery points during updates. Original source snapshots remain separate under `reference/` and the restored runtime under `runtime/desktop/`.
