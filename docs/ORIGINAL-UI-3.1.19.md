# Original 3.1.19 screen restoration

The Settings (`aQe`), onboarding (`Mte`), and Characters (`$9e`) components now mount directly from the preserved original renderer. Their original JSX, layout classes, icons, transitions, fields and styles are reused, rather than reconstructed HTML/CSS.

Source: `reference/original/dist/assets/index-CerpdyQV.js`

SHA-256: `e6047c7da76377260fa40b677cd3247b1743c542a994c8623edc89336a4c2b32`

Styles: the unchanged `index-Bk21F76i.css`, plus its original fonts and media. The package and installed executable report 3.1.19. The official public `https://updates.stonicai.com/staged/latest.json` and `latest.yml` feeds were checked and both reported 3.1.19. The published staged manifest URL returned 404; the renderer hash above pins the local preserved source, rather than claiming an official manifest hash match.

`backend/original-ui.cjs` verifies that source hash and fails if an integration anchor is missing or ambiguous. It serves an adapted copy in memory; preserved reference files are unchanged. Only the isolated components mount; the original application root and its cloud authentication flow do not run.

## Backend adaptations and deliberate differences

- Original native commands are adapted to this project's authenticated local APIs. Legacy protocol names containing `hermes` refer to the compatibility adapter; no Hermes agent or server is launched.
- Gemini step 1 configures this project's Gemini chat/original-voice connection. OpenRouter step 2 configures an independent Windows-encrypted computer-control key; planner/grounding models still need configuration under Advanced controls. ChatGPT step 3 uses this project's independent account connection and selected task model.
- Profile edits save when the original Save & Apply control runs. The profile badge says Local profile, since the copy does not claim a vendor account session. Vendor sign-out is disabled without such a session.
- Character activation uses the actual original picker and persona renderer, then stores the selected name, original personality text and voice gender in the local backend. Source character editing/catalogue storage retains the original local UI storage behavior.
- The original onboarding preview performs the local steps and hands off to this project's AI setup. Its Google sign-in and payment stages are omitted, as requested earlier. Optional WhatsApp input is not transmitted to the vendor.
- Vendor subscriptions display an unavailable-service explanation, rather than a payment card or claimed entitlement. Stonic Cloud, vendor Remote and hosted support integrations are not activated by restoring their UI. The existing independent phone pairing and other service controls remain under Advanced controls.
- Awareness and clap preferences remain opt-in. Camera preference and local tests do not add background camera monitoring. Original cloud feature descriptions are retained as part of the source UI; they do not prove those services are implemented in this copy.

## Access

SETTING opens the original Settings screen. CHARACTER and avatar options open the original Characters screen. `/#setup` opens the original onboarding. Advanced controls retains the project's existing service configuration and tests while remaining original screens are restored.

## Validation scope

Automated checks pin the renderer, check unchanged CSS delivery, reject missing/ambiguous source anchors, verify local profile saving, exclude computer-provider credentials from settings and exports and persist custom character configuration. Browser rendering checks use an isolated data folder and muted audio. Real microphones, camera captures, provider credentials, external sign-in and vendor services are not exercised by those checks.

The subsequent main-workspace section records the newer restoration and remaining differences. Earlier `RESTORATION-PROGRESS.md` records the independent reconstruction work; this document distinguishes the actual original components from that work.

Particle worker fix: the original renderer now resolves its unchanged particles worker from /assets/ after relocation. A regression test verifies the real worker route and bytes. Browser verification confirmed a ready WebGL canvas, non-empty particle pixels and different frame hashes over time, with no avatar fallback warnings.

## Main workspace restoration — October 30, 2026

The default Stonic 2 workspace now mounts the original 3.1.19 header (GJe), satellite/news panel chrome (WJe), central layout and controls (Y_e), avatar card (QJe/kse), right panel (NUe/yUe), chat/history/note/checklist editors, Visual Hub (n_e/Oz), guided tour (DEe), theme/profile menus, Memory (K9e) and Skills (iQe). These components and their styles come from the pinned renderer. The original human particle renderer uses its unchanged worker and shaders; stored character choices also enable the original gender-specific shape flag.

A local React controller in frontend/original-workspace.js connects those components to the independent workspace APIs. The prior workspace remains mounted behind the original view to run the existing Gemini speech, native notifications, reviewed agent tools, Face Lock and advanced configuration. The new view has a startup fallback. Original settings and character dialogs open inside the original workspace so the original guided tour can locate their controls. Standalone onboarding/settings entry points remain available.

Native zoom is represented by resizing and scaling the isolated workspace viewport. This preserves the original CSS viewport layout and fills the window instead of leaving blank space. Original click sounds and logos resolve from their proper root paths. Chat sessions, note metadata, skill descriptions and task checklists persist locally. Checklists are separate from executing agent jobs. Pending note/memory proposals retain explicit approve/decline controls. The original header receives real running task state and its Stop controls use this project's cancellation APIs.

Original voice-card New/Classic visual states use the existing configured voice runtime. Speaking/listening updates and live audio levels drive the original avatar. The mic control disables the real outgoing tracks while preserving playback. The voice gear now opens the original detailed Voice settings sheet. Advanced voice names, speech/listening models and pause tuning remain available under Advanced controls.

Visual Hub reads the existing local library, displays interactive HTML in the original sandboxed page frame, and retains zoom, fullscreen, clear and library selection/removal. New visual prompts use the project's generator. Full-page PNG saving reuses the original electron/services/visual-page-capture.js, including its isolated network-blocked capture session, through a bounded native action and the user's save-file dialog.

### Remaining differences

- The small Satellite panel keeps its original globe-preview role. **Expand** opens the bundled God's Eye View console, whose 28 layer modules and full control panels run locally from `features/gods-eye-view`. Provider keys are stored in Stonic's encrypted vault and passed only to the local console process; saving a key requires restarting that process. The separate World Monitor website is optional and remains an external service.
- Agent Town now loads the original bundled 0.4.1 office, sprites and controls inside its original 3.1.19 host. Its task connection uses the independent Stonic executor and review gates, as described below.
- Floating and Windows living wallpaper now reuse the original local presence manager and renderers, as detailed below.
- Agent tasks now expose the saved browser workflows, workspace search, approved desktop operations, shared Stonic skills and Visual Hub creation/revision through the existing review card. The browser profile remains isolated from the user's normal Edge profile.
- The Voice settings panel can select the bundled Hermes speech output. Continuous listening remains Stonic's recovered Pipecat/Gemini voice engine; Hermes' separate CLI voice recorder is not used by Stonic's active call path.
- Original hosted visual-designer tools, private Stonic accounts, cloud billing, hosted remote/support services and vendor updates are not included in the local renderer/runtime source. Local visual generation and the bundled God's Eye console remain available with the owner's providers. Profile status truthfully says Local profile, and account management opens the project's own AI connections.
- Advanced controls is retained for services whose original configuration screens are not connected yet.

### Validation

138 JavaScript tests passed, followed by targeted original UI/native-control checks after the final adapters. Isolated, muted browser checks exercised the real original composer, session history, note saving, Memory, Skills, New voice phase display, theme/profile menus, interactive saved HTML, tour entry/exit, panel resizing and proposal approvals without JavaScript console errors. A GPU pixel read confirmed visible human particles. Original full-page capture produced a 700 by 1898 image from a 400-pixel viewport, including the tail. Tests used fixture providers and temporary data; no live Gemini request, external account sign-in or real microphone/camera was used. The preserved original JS and CSS hashes remain unchanged.

## Voice, desktop presence and Awareness recovery — October 30, 2026

The original X_e/v_e Voice sheet is mounted directly from the verified renderer. Gemini connection checks, Standard (Live) versus Expressive (TTS), brain provider/model selection and Low/Medium/High thinking save to the independent voice runtime. Smart mode keeps the selected Stonic connection so Gemini conversation and ChatGPT tasks retain their existing routing. Credentials are encrypted for the current Windows account and restored on restart; tuning and model selections persist separately without keys. Leaving a key field blank keeps its saved value, and Remove forgets it. Cloud selection and the original Claude-specific Stay quiet switch remain disabled with explanations because their required services are absent.

Desktop presence uses the original JCe floating avatar, tSe living wallpaper and gCe host hook. Hash-verified desktop-presence.js and desktop-presence-native.js retain drag/snap, remembered position/size, click-through, fullscreen suppression, wallpaper attachment retries, power pausing and original menus. A narrow native bridge validates the sending window. Face Lock is checked independently of renderer messages, and a lost backend hides the companion. Wallpaper and the floating companion require opt-in; recovering them does not enable them.

Awareness uses the original local manager and long-running Windows focus watcher, including idle, call-microphone and display-keepawake signals. The recovered status setter updates the original badge. Its bounded local diary redacts private-window titles. Local context remains local until desktop-context sharing and proactive suggestions are separately enabled. Proactive reasoning uses the user's Gemini connection and shared hourly request budget; it checks fresh context, lock, call, video, private-window, absence and voice activity before and after a request. Suggestions use the same configured chat speaker when voice replies are enabled, with another fresh check before speech and cancellation when quiet conditions change. Stale suggestions are discarded rather than queued. No background screenshots or camera monitoring are exposed by this adapter.

Fixture checks cover native ownership/cleanup, trusted window boundaries, settings/key redaction, HTTP authentication, persistence, Face Lock, quiet gates and revocation while a reply is pending. Muted offscreen UI checks render the original sheet, floating particle avatar and wallpaper without attaching a window to the real desktop. Real Gemini keys, microphone audio, external call detection and Windows wallpaper attachment still require an on-device user trial; fixture rendering does not establish their live quality.

## Local feature bridge restoration — November 5, 2026

The preserved Memory UI protocol now reaches the shared Stonic 2 Memory Core for conversation turn writes, session completion, busy state, forget-by-query, follow-ups, recall packs, context, due reminders, character events, and memory-page operations. Its old renderer-side LLM relay no longer replaces Stonic's direct configured provider. Memory change events are forwarded from Stonic's authenticated local event stream to the original screen.

Original wake phrase and automatic-update controls now persist through Stonic settings; the original voice lane is persisted with the workspace instead of being reported as a fixed legacy value. Voice-provider selection writes through the recovered voice configuration. Awareness log entries use the privacy-filtered local timeline. Legacy desktop-task commands use Stonic's computer sidecar and continue to require an explicit confirmation. Grounded web searches use Stonic's Gemini research path. App information reports Stonic 2's native version and local feature status instead of the original app's hard-coded 3.1.19 value. Face Lock actions, dashboard feed/settings reads, remote status, native minimize, external links, and the signed Stonic 2 updater now route to the corresponding local service.

This pass intentionally stops before the requested full test round. The checks documented above describe earlier restoration work and do not verify these November 5 bridge changes. Original hosted login, billing, support, and vendor cloud services remain unavailable in this independent app, consistent with the earlier instruction to remove Google login and subscription cards.

The original workspace's legacy note, task, and chat save commands now persist into Stonic 2's local workspace, and its memory list/write commands use the shared Memory Core. The original native multi-file picker is available in the desktop host with per-file and total-size limits. These source changes also remain unverified until the deferred test round.

