# Six remaining workflow restorations — 5 November 2026

This records the current implementation in `D:\Stonic 2`. The preserved renderer is verified Stonic **3.1.19**. It does not establish parity with unavailable newer builds or private hosted services.

## Conversation tasks

Main typed-chat tasks belong to Stonic and remain in the same conversation. Cards show status, proposed tool arguments, approve/decline controls, cancellation, streamed output when available, and the final result. Existing execution boundaries and reviews still apply. New/beta voice uses this ownership too; Classic retains its existing agent delegation behavior. Agent Town remains available for deliberately delegated work. The configured task engine can be Stonic's loop or Hermes.

## Usage and output

The conversation toolbar displays the last provider-reported input/output/total token usage and any explicitly reported context limit. Missing limits remain unknown; no guessed 500,000-token limit is shown. Voice usage comes from its latest brain completion. This is request usage, not an exact tokenizer breakdown for individual memory sections. Task cards display real received output rather than a placeholder activity string.

## Folder skills

The canonical shared folder is `data\workspace\skills\custom` under the configured data directory. Existing JSON skills migrate once. Each package has `SKILL.md`, metadata, and optional resources. The existing Skills editor, chat/voice context, agent skill tools, and Hermes task integration share these records. External edits are rescanned. Settings → Agents & tools or Hermes provides Open skill folder and Import skill folder. Import accepts one skill package, preserves resources, lets task engines list and read bounded text resources through the reviewed skill tool, and rejects symbolic links and oversized packages. Delete/restore uses a local trash directory.

## Explicit screen and camera context

Use Attach screen / Attach camera in the conversation toolbar, or make an explicit request such as “Look at my screen.” Screen capture requires the desktop app and an owner-selected source. Camera capture requires Start camera and Take photo. The preview must be accepted; manual attachments are sent only with the next message. Camera tracks close after a photo, cancellation, timeout, or page exit. No background monitoring is added. Broker requests are one-use, authenticated, lock-aware, and cancelled with the turn. Image bytes are not persisted in conversation history by this workflow.

## Original phone interface

Stonic Remote reuses the original local phone HTML/CSS/assets while pairing through Stonic 2's restricted gateway. Desktop approval, device revocation, safe chat rendering, and scoped voice-session cleanup remain enforced. Provider credentials are not sent to the phone. The model control displays the desktop-selected model; independent phone model changes are not enabled. The original voice runtime supports one active phone/desktop call in this adapter. Phone audio over the actual network still needs a physical-device test; microphone access requires HTTPS, and arbitrary WAN traversal requires suitable networking/TURN configuration. The fixture verifies pairing, chat, and peer isolation without opening a real microphone.

## Full setup answers

The original setup handoff now stores the supplied age and sanitized questionnaire answers locally alongside profile/character choices. Settings → Setup & tutorials → View saved setup answers opens the saved answers inside the same settings panel. AI personalization is opt-in and can be disabled or the saved answers cleared. Dynamic inline panels preserve current input values and checkbox states when copied into the original settings layout.

## Verification scope

Automated tests use mocked providers and temporary data. Integration coverage includes same-chat task review and completion, shared skill packages/resources and linked-path rejection, one-use image sharing, actual usage propagation, setup persistence and opt-in context, original remote pairing, and scoped original-voice peer cleanup. Headless browser checks exercise the original workspace and phone markup. These checks do not establish real microphone quality, audible playback, live provider availability, or physical phone connectivity.

Verified results:

- `npm run check`: 128 JavaScript files passed syntax checks.
- `node --test --test-timeout=45000 tests/*.test.cjs`: 269 passed, 0 failed.
- `node tests/restoration-ui.browser.cjs`: original workspace task approval/result, usage, screen image delivery, synthetic camera cleanup, inline setup preferences, shared skills controls, and original phone pairing/chat passed.
- Bundled Python: `tests/voice-remote.test.py` passed 1 peer-isolation test; `tests/voice-interruption.test.py` passed 17 tests.
- Updated desktop launched as Stonic 2 from the D: project. Running API exposes the shared skill folder and context metrics, and the renderer contains the conversation task controls. Saved Gemini and original-voice configuration remains available.

Existing profiles whose questionnaire answers were discarded before this fix cannot have those answers reconstructed. Run the original setup again to supply them; future setup completions now preserve them.
