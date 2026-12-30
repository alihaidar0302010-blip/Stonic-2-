# Brain core improvements — 7 November 2026

> **Historical snapshot:** Written for build `0.1.7` / `brain-core-20261107`. The workspace is now on build `0.1.8` / `restored-workspace-20261124`; see `data/validation/` for the latest verification runs.

Stonic 2 build 0.1.7, revision `brain-core-20261107`. The restored renderer remains 3.1.19. The default local Qwen3 1.7B Q4_K_M model, three CPU threads, Hermes task engine and existing interface are retained.

## Changes

- Same-chat recall now retrieves earlier typed and voice turns in offline mode, when memory sharing/capture are enabled. Previously saved voice-call sessions linked to the conversation remain searchable. Global recall supplies saved memories rather than raw turns from unrelated chats.
- Search filters by conversation before limiting candidates. Overlapping search windows no longer discard a distinct newer correction. Compact reference context uses user evidence, orders newer matching messages first, and preserves the end of long instructions within the small context budget.
- Common polite commands such as “Could you please open YouTube?” take direct tool-planning paths. Direct searches, notes lookup, memory saves and quoted file creation avoid unnecessary model planning. Reminders, quiet controls and app navigation also recognize polite framing. Literal quoted content is preserved; compound actions are not silently reduced to one shortcut.
- Relevant tool candidates retain readable descriptions for the small model. Explicitly named native tools can still use the full registered catalog. Already completed direct actions are compared by parsed arguments to prevent redundant execution.
- “Read it” and similar strict file/site follow-ups resolve only from one successful recorded target in the latest Stonic task bound to that chat. Missing or ambiguous targets produce a clarification. Resolved actions still pass through review; this does not grant automatic file access.
- Queued voice requests run before queued ordinary chat, task planning and background work. Active generation is not interrupted. Existing queue limits, FIFO ordering within each priority and cancellation remain enforced.
- An already verified, running model is reused without an extra model-list probe on each request. Queue wait time is reported separately in performance metadata. The model context and CPU load settings were not increased.

## Verification

- 359 JavaScript tests passed, with no failures, skips or cancellations. Eleven tests cover the new recall, command, follow-up, tool-selection and priority-queue behavior. Test execution is serial for this PC.
- 175 JavaScript files passed syntax checks.
- Three browser workflows passed: offline settings and streamed/final chat replies; original restoration controls and task review/results; voice-origin task review and displayed Visual Hub output.
- `data/validation/brain-core-20261107.json` records an isolated test using the installed Qwen model and real Hermes runtime. The model recalled the corrected project code after twenty intervening turns; another conversation did not receive either raw project code. The provider adapter attempted zero external model requests.
- In that controlled test, five routine request forms used zero model planning passes, compared with 2–3 previously. This is a planning-pass comparison, not an overall speed percentage.
- The short corrected-code answer took about 2.6 seconds on the warm local runner (about 2.27 seconds to the first token). This is one text-to-answer fixture, not microphone-to-speaker latency or a promise for arbitrary questions.
- Real Hermes proposed a YouTube search without local-model inference and without executing a browser action before approval. The proposal was cancelled after validation. An automated integration test separately approved and read a temporary file through the real review path.
- Test profiles and temporary documents were isolated. Live microphone capture, phone calls and messages were not used. The desktop deployment check is recorded separately in `data/validation/brain-core-desktop-20261107.json`.

## Limits and recovery

Qwen 1.7B remains a small text model; complex reasoning and multilingual understanding retain its limits. Context recall depends on saved turns and enabled sharing/capture, not unlimited memory. Original Gemini listening and speech still require their existing network/provider connection. No new offline speech engine is included in this brain update.

Source backups are in `backups/brain-core-20261107`. Existing saved credentials are preserved; deployment compares the encrypted store privately and reports only its integrity result. The original installed Stonic application and private hosted services are unchanged.
