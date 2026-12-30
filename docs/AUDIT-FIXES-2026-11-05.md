# Stonic 2 audit fixes — 5 November 2026

Active project: D:\Stonic 2. Build: 0.1.1, audit-fixes-20261105. The preserved original renderer remains version 3.1.19; that label is not the Stonic 2 build version. System Health and the local state API expose both versions.

## Confirmed findings addressed

| Finding | Result |
| --- | --- |
| Face Lock storage read failure | An existing unreadable enrollment keeps the app locked. PIN, enrollment replacement, and disabling remain unavailable until secure storage recovers. Retry secure storage is available on the lock screen. |
| Media continues after lock | The shared lock/stop path stops standalone speech, cancels prefetched audio and snapshots, closes camera previews, and clears pending attachments. New capture/speech requests check lock state. |
| Vendor Remote onboarding | Settings → Stonic Remote now opens local pairing in the same right-hand settings pane. |
| Inline settings actions/live state | The adapter forwards every data-attribute action, mirrors live changes, and preserves active field values, focus, selection, and scroll. Normal sidebar phone approval was exercised. |
| Failed initial chat/task save | Run registration and initial persistence now share cleanup. Retrying after an I/O failure works; repeated failed task starts do not consume worker slots. |
| Late visual commit after Stop | Generation receives the task abort signal and checks it before saving. The cancelled provider response cannot add a visual. |
| Phone conversation continuity | Paired devices receive a persistent chat ID and use the shared workspace conversation path. The second phone request includes prior turns. |
| Silent skill truncation | Supported skill files retain all instructions; oversized files receive an explicit error. Agent reads return bounded pages with nextOffset and totalCharacters. |
| Stale tunnel callbacks | Tunnel and WhatsApp callbacks verify process ownership before changing current connection state. |
| Stale map readiness/failed startup | Desktop and browser hosts invalidate readiness when their map child exits, ignore obsolete child events, and terminate failed starts. |

## Additional reliability changes

- Computer workers have a two-minute startup limit, ten-minute execution limit, and five-second Stop grace period. Late events from an old worker cannot alter its replacement.
- Hermes has bounded startup and provider inactivity. Human review pauses its deadline; execution resumes the deadline. Cancellation closes its worker and local HTTP connections and aborts provider/tool work. Terminal cleanup resolves abandoned reviews.
- Chat/voice task ownership no longer changes with New/Classic display mode. Phone text uses an explicit conversation ID.
- Task status responses publish the corresponding conversation update before returning, fixing a completion/status polling race.
- Original Gemini speech keeps its playback queue alive while synthesis is active, even when event-loop scheduling delays the heartbeat. Provider inactivity stays bounded and interruption still cancels synthesis. An artificial busy-loop audio fixture covers this race.
- Idle workspace polling transfers full state about every 30 seconds, with debounced refreshes for feature events and faster refreshes while work or live voice is active. The parent keeps its lightweight lock check but avoids unnecessary idle full-state fetches.
- God’s Eye’s provider checker now serves both development and preview, respects package import boundaries, and preserves plugin order. Its sky asset test uses a decoded Windows filesystem path.
- Computer dependencies have an exact installed-Windows snapshot in features/computer/requirements.windows.lock.txt. This pins the bundled package set; a fresh installation from that lock has not been tested.
- npm run verify:all provides one entry point for syntax, Stonic tests, browser workflows, offline Python tests, and the separate God’s Eye boundary/unit/allocation checks. npm run test:audit-ui runs the added isolated browser probes.

## Preservation and verification

Changed originals were preserved in D:\Stonic 2\backups\audit-fixes-20261105. Application edits used a SHA-256 manifest to reject changes if their source had changed since staging. Tests use temporary data, fake children, mocked providers, and synthetic camera/audio streams; they do not use owner API keys or physical media devices.

Final verification:

- Stonic JavaScript: 293 passed, zero failures.
- Offline Python voice/audio fixtures: 49 passed, zero failures (17 interruption, 1 remote isolation, 10 read-aloud, 7 pipeline including busy-event-loop recovery, 8 retry, 6 clap detection).
- God’s Eye: 9,094 ordinary tests passed, 11 skipped, zero failures; both allocation test runs passed (1 and 14 checks).
- God’s Eye import/package boundary checks passed; 1,039 modules and 80 portable entries were checked.
- Added browser workflows passed: normal Settings → Remote, live incoming pairing, visible approval, speech/camera lock cleanup, child exit/startup supervision.
- Existing restored-UI workflow passed: same-chat task review/result, usage, screen delivery, camera cleanup, saved setup preferences, skill controls, and phone pairing/chat layout.
- The JavaScript syntax gate passed for 139 files before the final small refinements; changed files were parsed again by the final unit/browser checks.

The first final pass exposed an asynchronous task-status/chat-update race and a playback-context timeout under delayed event-loop scheduling. Both were fixed; the final counts above are from the subsequent successful runs.

## Remaining engineering work

These runtime fixes do not replace the overlapping original-renderer/adapter settings architecture with a single component/state system. Long-term task archival and paginated history remain useful follow-up work; existing histories were preserved. The project root still needs a deliberate Git baseline that accounts for nested vendor repositories and local customizations. Automatic updates still need a valid signed release feed.

Physical microphone quality, natural voice interruptions/latency, phone-over-LAN connectivity, WhatsApp delivery, real computer-control accuracy, and provider-backed map layers need owner-device acceptance. No claim is made that every original/private hosted feature or all possible project bugs are recovered.
