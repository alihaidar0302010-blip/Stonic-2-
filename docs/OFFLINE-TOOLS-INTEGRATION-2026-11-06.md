# Stonic 2 offline tool integration — 6 November 2026

Build **0.1.4**, revision **offline-tools-20261106**. Restored Stonic renderer remains **3.1.19**. The offline Qwen3 1.7B Q4_K_M brain remains the default with 3 CPU threads, a 2,048-token context, and ordinary 160-token replies. Original voice settings and saved accounts are preserved.

## Connected capabilities

The existing Stonic task executor now accepts local-model tool plans: **30 built-in tool families plus 16 installed Scrapling tools = 46 available tool definitions** when Scrapling is enabled and connected. The browser family includes **47 original browser actions**, including navigation, DOM inspection, interaction, tabs, downloads, cookies/storage, emulation and reviewed scripts.

| Group | Connected functions |
| --- | --- |
| Files and desktop | List/search/read/write workspace files; safe reviewed terminal commands; system information; opening items; notifications; clipboard read/write; configured computer-control engine |
| Knowledge and work | Notes, local Memory Core, forgetting, reminders, task status/cancellation, app navigation, original skill management/resources and execution through the task engine, configured plugins |
| Visual Hub | List, create and revise self-contained visuals with the local model; incomplete generation is rejected before saving |
| Research | Full original browser adapter; browser-based web research; public API catalog; breed-health references with visible attribution; all installed Scrapling MCP tools |
| Integrations | Readiness/status checks and reviewed actions for existing Dograh and WhatsApp connectors |
| Conversation | Typed and voice requests use the shared local task engine; verified results are delivered into the same conversation; requested summaries use returned data locally |

Local reasoning and local tools do not require an AI provider key. Remote websites still require internet. Catalog and breed data can use existing cached records; initial acquisition requires internet. WhatsApp and Dograh still require configured accounts and connectivity. Computer vision/control uses its separately configured vision provider: this text-only model does not gain image understanding. Existing voice engines retain their own provider requirements. This release does not create credentials, pair accounts, or implement private Stonic hosted services.

## Execution and UI

Each model-selected action is validated against its tool schema and uses the existing review card before execution. Declines, invalid arguments and actual errors stop the task without false completion claims. Plans are pinned to the local engine for their lifetime, with no hidden cloud fallback. One active local task and a bounded inference queue avoid overloading this CPU. Stop, lock and shutdown cancel in-flight work. Existing sharing preferences still control access to notes and memory; proactive awareness keeps its existing consent flags and waits while the brain is busy.

The existing Settings → Offline brain pane shows Connected tools and their requirements. No additional settings window or new visual system was introduced. Original saved Gemini, ChatGPT, voice, computer and integration settings are retained.

## Faults corrected during actual checks

- Preserved exact quoted file content, PowerShell commands and plugin inputs rather than asking the small model to rewrite them.
- Normalized wildcard directory roots before file search; stopped an unsolicited follow-up open action after a completed search.
- Kept the latest user instruction when shortening reference context.
- Fixed Scrapling's stale Windows launcher after the folder moved from Desktop to D:, and repaired its setup script quoting.
- Kept cached API results usable when online refresh reports a warning.
- Removed duplicate streamed/saved reply rendering at chat completion.
- Kept actual source attribution in task results and chat summaries.

## Local validation

**337 JavaScript tests passed**, along with syntax validation, five browser workflows, and **13 actual reviewed local-tool scenarios**. The actual tool scenarios used the installed CPU model, a disposable workspace/profile, a real local plugin, real file operations, a restricted terminal print command, rendered Visual Hub output, and a real Scrapling request to a loopback fixture. External provider requests during this smoke run: **0**. No real messages or phone calls were sent. Vision and hosted accounts were covered through controlled adapter tests, not live third-party operations.

The earlier successful **49 Python voice tests** and **7 actual plain-brain scenarios** are retained unchanged in the final report; they were not needlessly rerun. God's Eye code was unchanged; its previously recorded 9,109 passes and 11 platform skips are not represented as a new map run.

| Check | Result | Evidence status |
| --- | --- | --- |
| voice-interruption | Passed | Earlier successful unchanged test |
| voice-remote | Passed | Earlier successful unchanged test |
| voice-read-aloud | Passed | Earlier successful unchanged test |
| voice-tts-pipeline | Passed | Earlier successful unchanged test |
| voice-tts-retry | Passed | Earlier successful unchanged test |
| clap-detector | Passed | Earlier successful unchanged test |
| real offline brain regressions | Passed | Earlier successful unchanged test |
| JavaScript syntax | Passed | Rerun for this release |
| Stonic regressions | Passed | Rerun for this release |
| settings, lock and embedded-map workflows | Passed | Rerun for this release |
| restored UI workflows | Passed | Rerun for this release |
| offline brain and connected-tools settings | Passed | Rerun for this release |
| real reviewed offline tools | Passed | Rerun for this release |

| Actual local scenario | Tools executed | Review cards | Elapsed on this machine |
| --- | --- | --- | --- |
| Show system information | system_info | 1 | 0.21 s |
| Use terminal to run this PowerShell command: Write-Output "STONIC_LOCAL_OK" | terminal | 1 | 0.41 s |
| Use plugin with name "fixture-plugin" and input "PLUGIN_LOCAL_OK". | plugin | 1 | 0.24 s |
| Create hello.txt containing "Hello from the offline tools". | write_file | 1 | 0.25 s |
| Read "hello.txt" | read_file | 1 | 0.22 s |
| Read "hello.txt" and summarize it in one sentence. | read_file | 1 | 4.20 s |
| Create chain.txt containing "Cedar42", then read "chain.txt". | write_file, read_file | 2 | 23.11 s |
| Search files for hello | search_files | 1 | 5.04 s |
| Save a note titled "Offline fixture" with body "Local tools work". | save_note | 1 | 5.52 s |
| Remember that my fixture project code is Cedar42. | save_memory | 1 | 5.45 s |
| List my skills | skill | 1 | 10.06 s |
| Create a simple Visual Hub visual with one blue square. | visual | 1 | 26.48 s |
| Use scrapling_make_request to fetch text from http://127.0.0.1:49823/ | scrapling_make_request | 1 | 35.01 s |

These timings include tool planning, execution and test review polling; they are observations, not speed guarantees. A 1.7B model has limited reasoning and context. Complex coding, long plans and language ambiguity can still require clarification, smaller steps or an explicitly selected stronger online brain.

## Evidence and recovery

- data/benchmarks/offline-tools-final-validation-20261106.json — final gates, explicitly marking unchanged retained checks.
- data/benchmarks/offline-tools-smoke-20261106.json — actual reviewed tool cases and zero external-provider requests.
- data/benchmarks/offline-tools-visual.png — generated visual rendered and checked for a visible blue square.
- data/validation/offline-tools-validation-20261106.log — final raw output.
- data/validation/offline-scrapling-tools-20261106.json and offline-scrapling-local-check-20261106.json — real installed MCP discovery and loopback execution.
- docs/OFFLINE-BRAIN-VALIDATION-2026-11-06.md — original model benchmark and plain-brain validation.
- backups/offline-tools-20261106 — original copies of files changed by this release.

Rerun the complete project verification with npm run verify:all from D:\Stonic 2. This includes locally installed optional model/tool smoke checks when their runtime is available.

## Desktop activation and persisted-offline startup

The real desktop was restarted on this release. Its backend confirmed offline selected, the local model ready, all 46 tool definitions available, and 16 Scrapling tools connected. A real greeting returned “Hello, I'm Stonic.” in 1329 ms. Saved ChatGPT sign-in, Gemini and original voice configuration, selected voice engine, API-model settings and workspace path were compared with the pre-update metadata and retained. Evidence: data/validation/offline-tools-activation-20261106.json.

A final owner-profile check exposed an older bootstrap screen calling new URL on the local provider label. This prevented a persisted offline selection from mounting the restored renderer after restart. Provider display names now tolerate non-web/local values. The browser test now selects offline mode before the first page load, then confirms the real workspace, inline settings and streamed reply. Syntax and all relevant browser workflows were rerun successfully after this fix; actual tool/brain execution was unchanged. Evidence: data/benchmarks/offline-tools-startup-validation-20261106.json and data/validation/offline-tools-startup-validation-20261106.log.

The actual desktop accessibility tree subsequently showed the restored v3.1.19 workspace, CHARACTER and SETTING controls. The Windows automation helper could not open the settings pane because its input geometry was unavailable; inline settings were verified by the browser workflows, and all tool readiness was verified through the desktop backend.
