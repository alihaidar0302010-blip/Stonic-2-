# Conversation and embedded-map fixes — 5 November 2026

Build: Stonic 2 0.1.2 (conversation-fixes-20261105). The original renderer remains 3.1.19. Changed originals are preserved in D:\Stonic 2\backups\conversation-fixes-20261105.

## User-visible changes

- **Quiet mode:** “Just keep quiet for five minutes” is handled as a temporary speech control without a provider call, agent task, reminder, or wake-up announcement. During quiet mode the original/compatible voice brain stays silent until expiry or “resume speaking.” Typed responses remain readable and their speech is suppressed. The voice controls show the temporary quiet state. Quiet mode does not alter the saved auto-speak preference and is reset on app restart.
- **Local reminders:** “Remind me for water after five minutes” and “Remind me to drink water after five minutes” use the local reminder store. Confirmation identifies the reminder text after a colon rather than making the future reminder sound like a current event.
- **Images:** “Tell me about this image” without image data produces an attachment/approved-preview instruction, rather than a blanket claim that Stonic cannot analyze images. Attached images remain in the current model request. Explicit “Tell me about my screen” requests invoke the existing consent preview; generic image references never capture the screen or camera automatically.
- **Research:** failed assistant lookups report fixed explanations for quota, key/permissions, unsupported search/model, timeout, network, or temporary provider failures. System Health shows the last assistant lookup’s state. Unverified responses without usable source links are not presented as verified company facts. These changes do not establish that a live key/model has working Google Search; that still needs a live owner test. No live provider call was made for validation.
- **Capability guidance:** ambiguous balance requests require identifying the balance/account, and ambiguous game-panel requests require clarification. Images/earlier assistant text are not proof of external company information.
- **God’s Eye inside Stonic:** expansion previously invoked world-view/open and created a separate Electron BrowserWindow. The ordinary expanded map now loads ?embed=full in its existing frame. Other Open actions use an embedded full-console dialog in Stonic. Native Open sends a workspace event instead of creating another window. Exit releases the embedded view, and map restart refreshes open map frames with the new local address.

## Hermes false-success correction

The owner’s task 09fbf986-ae86-4036-86b9-37275ab43312 returned Hermes’s explicit empty-response diagnostic but was recorded as done. The worker now forwards structured completed/failed/interrupted/partial outcomes, and the Node bridge rejects empty terminal diagnostics. Two consecutive empty provider replies stop the worker rather than allowing a long empty retry chain. Legacy done records with that exact Hermes diagnostic are corrected to error on startup, keeping their original result and previous-status metadata. Ordinary answers containing the word “error” are unaffected. No task was automatically retried and no provider/model/account was changed.

## Validation

- Final main JavaScript suite: **308 passed, zero failures**, including the new Hermes result/worker tests.
- Focused post-refinement checks: **52 passed, zero failures**, including voice connection lifecycles, quiet mode, image handling, task results and native map navigation.
- Browser workflows passed: local phone approval, settings event mirroring, synthetic lock/media cleanup, original restored-UI workflows, and God’s Eye opening/expanding/restarting inside Stonic without creating a popup.
- All 26 staged JavaScript files passed syntax checks before installation; subsequent refinements were parsed by targeted and browser tests.
- Tests use temporary state, fake providers/children, and a fixture map console. No real microphone, provider key, phone call, WhatsApp message, or image was transmitted.
- God’s Eye source/rendering code and the Python voice runtime were not changed in this update; the previous complete map and offline Python suites are recorded in AUDIT-FIXES-2026-11-05.md.

The owner requested waiting for the active task before restarting. That task subsequently terminated with an empty model response; its incorrect done status is repaired by this build. Existing reminders, conversations, and task output were preserved.

## Deployment verification

Stonic was closed normally after its active task terminated, then restarted on build 0.1.2. The local API confirmed zero active tasks and the affected record as error / hermes_empty_response, with its result and previous-status metadata intact. Desktop window inventory showed one Stonic 2 window. A native visual expansion attempt could not be completed because Windows capture returned “coordinate input geometry is unavailable” and then “FrameArrived timed out”; the independent browser expansion/restart tests passed. Live display confirmation remains with the owner.
