# Stonic 2 project review — 5 November 2026

**Resolution note:** the ten confirmed findings below describe the pre-fix baseline. The fixes and current verification are documented in [AUDIT-FIXES-2026-11-05.md](AUDIT-FIXES-2026-11-05.md).

Review target: `D:\Stonic 2`. This is a review of the active application and integration code, backed by isolated reproductions. I made no application source edits and did not change owner conversations, credentials, biometric records, or device settings during this review. All camera/audio and process-failure probes used simulated devices or temporary fixtures.

**The current test suite passes while important integration bugs remain.** The main suite does not include the separate God’s Eye package, Python checks, or all original settings workflows.

## Confirmed findings, in priority order

### 1. P1 — an unreadable saved Face Lock record silently disables the lock

[facelock-manager.cjs:224](</D:/Stonic 2/backend/facelock-manager.cjs:224>) catches decryption/parsing errors and returns the same `null` value used for an unenrolled installation. The constructor then reports the application unlocked and Face Lock disabled.

**Reproduction:** a temporary saved lock record plus a store that throws a decryption error produced `enabled=false`, `locked=false`, while the saved file remained present. No real biometric record was read or changed.

**Fix:** distinguish a missing file from an unreadable existing enrollment. Preserve the enrolled/locked state on read failures and show an explicit recovery path. This does not change the original documented limitation that someone who controls the Windows account can remove the lock file.

### 2. P1 — lock does not stop all local media

[context-capture.js:11](</D:/Stonic 2/frontend/context-capture.js:11>) handles broker capture completion but not lock events for a manually opened preview. [chat-speech.js:135](</D:/Stonic 2/frontend/chat-speech.js:135>) likewise has no lock-triggered cleanup of its own playing audio. [features.js:306](</D:/Stonic 2/frontend/features.js:306>) stops the live call when locking, but does not stop these two separate media owners.

**Reproduction:** after simulated lock events, a synthetic camera track remained `live` with the preview open, and an offline typed-reply audio fixture remained `speaking` and unpaused.

**Fix:** one lock/stop cleanup path should cancel manual snapshots, close their tracks/dialogs, stop typed playback and prefetched chunks, and clear sensitive pending attachments. Existing ordinary-chat/provider cancellation on lock was separately checked and passed; it should be preserved.

### 3. P2 — the normal Stonic Remote settings tab still directs users to the vendor cloud

[original-bridge.js:125](</D:/Stonic 2/frontend/original-bridge.js:125>) supplies local status to `stonic-remote:ensure`, but the original Remote component still presents its cloud onboarding.

**Reproduction:** with the independent local gateway already running, Settings → Stonic Remote displayed `app.stonicai.com`, “Starts after you sign in,” and “Sign in with the same email,” instead of the local pairing controls. The local controls could be reached only by invoking the advanced Remote adapter in the isolated browser.

**Fix:** wire the normal Remote tab to the independent gateway and its approval/pairing workflow, retaining the existing visual style.

### 4. P2 — copied settings panels lose dynamic actions and live updates

[features.js:370](</D:/Stonic 2/frontend/features.js:370>) resolves copied button events by ID, field, feature, or three specific task attributes. Buttons such as `data-pair` are not resolved. Meanwhile [features.js:248](</D:/Stonic 2/frontend/features.js:248>) and its polling loop update the hidden source panel rather than the visible copy.

**Reproduction:** an incoming phone request appeared in the hidden source panel but not in the visible settings panel. After explicitly reopening the local Remote panel, clicking its visible **Approve phone** button left one pending request and zero paired devices. Other data-attribute button families, including the advanced Visual Library controls, need the same routing audit; those families were identified in code but not all clicked individually.

**Fix:** share actual component state/actions between the panels instead of copying HTML. At minimum, support every action attribute and mirror live state without overwriting unsaved form values.

### 5. P2 — a failed initial chat save can permanently wedge that conversation

[workspace.cjs:215](</D:/Stonic 2/backend/workspace.cjs:215>) saves the first user message after registering the run but before entering the `try/finally` that removes it. An I/O failure skips that cleanup.

**Reproduction:** a temporary filesystem failure returned HTTP 500. After removing the obstruction, retrying the same conversation returned HTTP 409, “This conversation is already responding,” despite no provider request being active.

**Fix:** cover all work after run registration with cleanup and restore consistent state when persistence fails. Apply the same check to other startup/checkpoint operations.

### 6. P2 — stopping a visual task does not cancel its generation or prevent a late save

[agent-tools.cjs:166](</D:/Stonic 2/backend/agent-tools.cjs:166>) does not forward the task’s abort signal to `createVisual`. The callback at [feature-suite.cjs:122](</D:/Stonic 2/backend/feature-suite.cjs:122>) can continue its provider call and write to the library.

**Reproduction:** approve a fixture visual action, hold its provider response, stop its task, then release the response. The provider signal was not aborted; the task ended as `stopped`, but one new visual was saved after Stop.

**Fix:** propagate cancellation through tool callbacks and check ownership/cancellation again immediately before committing generated output.

### 7. P2 — phone text conversation has no multi-turn context

[feature-suite.cjs:138](</D:/Stonic 2/backend/feature-suite.cjs:138>) invokes the assistant with only the current phone message, without a per-device chat history or linked chat ID.

**Reproduction:** after telling the phone a unique fixture code, the next request asking about it reached the model with one user turn and no copy of the earlier code. The phone UI displays a conversation that the model does not receive.

**Fix:** assign each phone an explicit conversation/session, preserve a bounded history, and associate its task results with that session.

### 8. P2 — long skill imports silently discard instructions

[skill-folders.cjs:4](</D:/Stonic 2/backend/skill-folders.cjs:4>) truncates instruction content to 12,000 characters; the writer also truncates it. Import accepts substantially larger `SKILL.md` files and rewrites the imported package without warning.

**Reproduction:** importing 15,026 characters of instructions produced 12,000 characters in the copied package, with the ending instructions absent from disk.

**Fix:** preserve the entire supported file, or reject an oversized skill with a clear message. Truncate only model context presentation and expose that fact separately from stored content.

### 9. P2 — old tunnel callbacks can detach a replacement phone tunnel

[remote.cjs:38](</D:/Stonic 2/backend/remote.cjs:38>) assigns `tunnel=null` from exit/error callbacks without checking which child owns the callback.

**Reproduction:** stop tunnel A, start tunnel B, then deliver A’s delayed exit. Status reported no tunnel, and Stop no longer killed B. This probe used fake child processes and made no public tunnel.

**Fix:** guard callbacks by child identity or lifecycle generation and await old-process teardown where necessary. The WhatsApp bridge has a similar unguarded exit pattern and deserves the same check; that separate path was code-reviewed, not exercised against a real account.

### 10. P2 — God’s Eye process failures leave stale readiness or a running failed startup

[main.cjs:35](</D:/Stonic 2/desktop/main.cjs:35>) records an exit in a local startup variable, but does not invalidate the published address after successful startup. [main.cjs:41](</D:/Stonic 2/desktop/main.cjs:41>) throws on timeout without stopping the child.

**Reproduction:** a simulated sidecar exit after readiness retained a nonempty address. A simulated startup timeout did not kill its child. No real map process was stopped.

**Fix:** supervise the process throughout its lifetime, invalidate its pointer/readiness on exit, terminate failed starts, and provide a bounded recovery action.

## Other weak points

- **Separate validation gates:** root `npm test` excludes the Python tests and God’s Eye package. God’s Eye’s own architecture check currently fails on the import from `server/providers/local.js` to `server/standalone/provider-check.js`. Its own unit suite also fails three checks: the provider-check plugin lacks the expected preview-server hook, a plugin-order assertion no longer matches the extended plugin list, and a sky-asset test uses a URL pathname that is invalid for this Windows path with spaces. The sky image exists on disk; that failure does not establish a missing production asset.
- **Sidecar deadlines:** the direct computer runner has no explicit startup-ready deadline; the Hermes wrapper has no overall worker-start/completion deadline. A silent child can leave work waiting indefinitely. This is a code-reviewed reliability gap, not a measured live failure.
- **Growing state and repeated transfers:** task histories are retained without a bounded archive policy. Whole workspace/feature snapshots are serialized and polled repeatedly, including a 2.5-second workspace refresh. Long usage can increase disk writes, response size, and UI work. No large-history performance benchmark was run.
- **Settings architecture:** preserved React screens, copied legacy panels, polling, and event streams maintain overlapping state. The reproduced Remote failures demonstrate the cost of this split. A common settings-state layer would reduce repeated restoration bugs.
- **Brain/session consistency:** New/Classic mode changes task ownership, while phone and voice flows do not all carry a durable chat ID. Routing and task ownership should be independent of a presentation mode.
- **Reproducibility and release traceability:** the project root is not a Git repository. The computer runtime requirements include broad version ranges. The package reports `0.1.0` while preserved UI labels report the original `3.1.19`. Add version control, reproducible runtime locks, and a distinct Stonic 2 build identifier.
- **Live-service coverage:** the fixtures do not establish microphone quality, end-to-end speech latency, physical phone connectivity, desktop-control accuracy, WhatsApp delivery, or live map-provider behavior. Those need a repeatable owner-device acceptance run.

## Validation and scope

- Main JavaScript suite: **283 passed, 0 failed**.
- JavaScript syntax check: **131 files passed**.
- Python fixtures: **48 passed** across interruption (17), remote peer isolation (1), read-aloud (10), TTS pipeline (6), TTS retry (8), and clap detection (6).
- Additional audit probes reproduced the findings above using temporary state, synthetic media, fake process events, and an isolated headless browser. The existing chat lock-abort path passed.
- God’s Eye architecture check: **failed** on the provider/standalone dependency edge.
- God’s Eye ordinary unit suite: **9,091 passed, 3 failed, 11 skipped**, out of 9,105 tests across the separate package. Its runner stops on these failures, so its later allocation probes did not run.

This is not a current vulnerability scan of every bundled third-party dependency. Private hosted services and unavailable newer Stonic code cannot be certified by inspecting the preserved 3.1.19 build.

Suggested order: fix lock/media behavior, settings routing and controls, and storage/cancellation cleanup first; then repair phone continuity, package preservation, process supervision, and the independent God’s Eye validation gate.

Audit probe scripts and captured JSON are in `C:\Users\laalh\AppData\Local\Temp\stonic-project-audit-20261105`: `reproduce.cjs`, `media-and-sidecar.cjs`, `settings-probe.cjs`, and their JSON outputs. Their tests do not modify the running Stonic application.
