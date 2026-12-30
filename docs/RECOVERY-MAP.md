# Original Stonic recovery map

This map records how the saved Stonic 3.1.19 code and bundled repositories connect to Stonic 2. It distinguishes local source recovery from vendor-operated services.

## Local features now connected

| Source area | Stonic 2 connection |
| --- | --- |
| Original Stonic renderer and assets | The pinned 3.1.19 renderer supplies the workspace, settings, character picker, onboarding, tour, Memory, Skills, Voice, chat, notes and Visual Hub. The local bridge adapts its commands to Stonic 2 storage and services. |
| Original and Hermes voice | The default Original Stonic mode uses Pipecat/Gemini for continuous listening, interruption and expressive replies. Selecting Hermes speech routes live turns through Stonic's compatible microphone/VAD and transcription path, then uses Hermes built-in TTS. ElevenLabs is another output choice. |
| Original BrowserManager | Agent tasks use a separate persistent Edge profile. Reviewed actions cover navigation, snapshots and refs, DOM queries, click/fill/type/form/select/hover/press/scroll, tabs, downloads/uploads, cookies, storage, headers, credentials, geolocation, viewport/color/offline modes, screenshots/PDF and page scripts. |
| Original system and computer handlers | Reviewed task tools now include bounded file search, workspace reads/writes, terminal, opening a workspace item, local system information, clipboard text, notifications, and the existing computer-control runner. |
| Original Skills and Hermes task loop | Hermes receives Stonic's reviewed tool set and shared Memory/Skills context. Its skill tool can list/read/save Stonic skills; its visual tool can list/create/revise Visual Hub entries. The separate Hermes web dashboard is not opened. |
| Visual Hub | Existing local library, sandboxed interactive pages, revisions, trash/restore, exports and provider-backed generation remain in place. Agent tasks can now create and revise library pages through the same generator. |
| God's Eye View repository | The full bundled console runs as a local Vite process. Stonic opens its full UI inside the existing application; the separate native globe window has been removed. Its 28 layer modules remain in the repository. Provider key status and updates use the original key registry, Stonic's encrypted vault, and a native-only environment handoff; restarting the console applies changes. |
| Desktop presence | Stonic 2 uses the preserved original native presence manager/renderers for the floating companion and Windows living wallpaper. Original shortcuts, tray, lock safety and shutdown remain in the desktop host. |

## Boundaries

- The preserved Stonic renderer is the local 3.1.19 build. It cannot supply UI or code that only exists in an unavailable later vendor build.
- Stonic cloud authentication, subscription entitlements, hosted Visual Hub designer tools, private integrations, support services and vendor update signing/feed are not part of the local source.
- Live network layers and provider checks need their public feeds or the owner's own API keys. Stonic reports configuration separately from a successful live provider call.
- Stonic keeps the original Pipecat/Gemini call as the default. Hermes CLI's terminal hotkey recorder is not mounted as a second microphone UI; Hermes speech selection uses Stonic's compatible mic/VAD and transcription path with Hermes TTS.
- Real camera, microphone, phone pairing, OS notifications, browser interaction, desktop control and provider calls require device-session verification after restart.

The expanded browser and agent operations, God’s Eye key handoff, and selected Hermes chat speech are integrated. Validation passed all 255 Stonic tests, all 116 JavaScript syntax checks, and a production build of the bundled God’s Eye console. A native desktop restart also confirmed God’s Eye auto-start, its Vite entry module, and HTTP 200 for the full-console and globe-only routes. Live microphone/camera sessions, provider-backed layers, notifications, desktop-control actions, and update delivery still need owner-device or provider verification.


## 5 November 2026 — six workflow restorations completed

See [Six remaining workflow restorations](SIX-RESTORATIONS-2026-11-05.md) for conversation-owned tasks, real usage/output, shared SKILL.md packages and resource access, explicit screen/camera snapshots, the original phone interface on the local gateway, complete setup answer persistence, verification results, and remaining physical-device checks. This dated entry supersedes older missing/simplified descriptions for those six areas.
