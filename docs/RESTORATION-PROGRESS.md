# Local restoration — October 29, 2026

The eight areas below are implemented in the editable Stonic 2 project. Original media and the awareness timeline source are reused where available. New adapters connect them to this project's providers and storage. This is an independent reconstruction; it is not a claim that every original screen, animation or hosted service is identical.

| Order | Area | Restored behavior | Validation |
|---|---|---|---|
| 1 | Setup | Welcome, honest local capability check, optional name/location/profession, nine characters, original sample recordings, original opt-in score, saved profile and AI setup handoff | Profile/character persistence, invalid input rejection, media availability and rendered navigation passed |
| 2 | Guided tour | Nine guided steps, control highlighting, original male/female recordings, narration toggle, back/next and cleanup | Narration switches to the right files, releases previous audio and stops on dismissal |
| 3 | Settings | Task account in the settings shell, profession field, local camera selector/preview/photo, tutorials | No capture on opening settings; explicit preview and cleanup tested with a synthetic browser MediaStream; account shell inspected |
| 4 | Double clap | Local transient detector, double-clap timing and cooldown, independent word/clap settings, shared microphone lifecycle | Six synthetic PCM tests passed; physical claps and ambient-room rejection still need a microphone trial |
| 5 | Awareness | Recovered original Timeline and private-title sanitizer, persisted bounded history, idle/back events, local view/clear, digest for already-approved proactive context | Opt-in, private browsing/password-manager redaction, persistence, idle deduplication and clearing passed |
| 6 | Character experience | Original samples in character settings, opt-in hover/click audio; preview cleanup and suppression during speech | All nine sample assets and original feedback audio checked; tour/media cleanup exercised |
| 7 | Desktop | Companion start/end/interrupt/stop/hide controls, idle/speaking/task indicators, in-app task review strip | Companion action allowlist and phase transitions tested; strip follows synthetic task events. Live floating-window behavior needs the restarted native host |
| 8 | Visual Hub | Library search/sort, version preview and restore alongside existing export/trash/library features | Real local visual revision routes exercised with fixture generation; restoring preserves the replaced content in history |

Validation: 126 JavaScript tests passed, 20 voice Python tests passed, 6 clap Python tests passed; 18 isolated browser workflow checks passed without console errors. Camera, audio and provider inputs in the browser checks were fixtures. No real microphone/camera capture, Gemini call or external account sign-in was performed during these checks.

Open **SETTING → Setup & tutorials → Run setup / Start guided tour**. Original interface sounds can be enabled in **Desktop** or **Setup & tutorials**. Double clap starts only after enabling it and explicitly starting the background microphone under **Wake word**. Awareness remains opt-in. Camera testing stays local.

Original source: `reference/original/electron/services/awareness-timeline.js`; recovered module: `backend/original-awareness-timeline.cjs`. Original assets are served from `reference/original/dist/onboarding`, `tour` and `audio`.

The owner's data directory is preserved. Code is backed up under `archive/before-local-restoration-*` during deployment. Restart Stonic 2 to load backend/native changes; the in-memory Gemini key needs re-entry after restart. Original hosted accounts, billing, cloud APIs, and the vendor's update service require their authorized services. Specialized original Visual Hub tools and exact visual parity remain outside what these local restorations prove.
