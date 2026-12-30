# Stonic 2 brain and interface repairs — 6 November 2026

Build 0.1.6, revision `brain-connection-repair-20261106`. Restored Stonic renderer remains 3.1.19; its colors and layout assets were preserved.

## Changes

- **Settings controls:** copied controls retain a stable link to their handlers, including buttons with no original ID. The original Save & Apply footer saves the active inline section. Voice-engine drafts survive saving multiple provider groups. CPU selection falls back to the saved setting when runtime status omits it. Changing only reply length does not interrupt tasks or switch/restart the brain.
- **One settings pane:** all 19 added sections were opened through the actual restored sidebar and checked for separate settings dialogs. Native and added settings remain in the original settings interface.
- **Task review and results:** the real root-page Review notification opens and focuses the actual approval controls, closes settings and exits an expanded Visual Hub. Historical unlinked completed tasks no longer fill every conversation. Recent results are collapsible. Revision Preview targets the original Visual Hub.
- **Durable voice history:** final voice transcripts save incrementally to the same chat used by typed messages. Retries deduplicate by message ID; ending a call awaits its final history flush. Voice model requests can use recent typed context. Voice messages already saved to chat are not displayed a second time as temporary transcripts.
- **Offline memory:** automatic turn capture respects its saved setting in offline mode. Model-based background digestion remains paused offline. Chat-history saving is independent of automatic memory digestion.
- **Command routing:** ordinary statements such as “I remember my grandmother” and “Today I read a book” do not launch tool tasks. Questions about finishing school or yoga do not return unrelated task progress. Book/movie reviews do not open tool approvals. Common website names, including YouTube, map directly to browser proposals. Busy tasks produce a useful response rather than another failed launch.
- **Real Hermes handoff:** offline mode respects the selected Hermes engine. The sequential dispatcher used by the bundled Hermes 0.17.0 runtime is now intercepted correctly; the previous `_invoke_tool` override alone was insufficient. Native schemas are discovered by Hermes, exposed through the local model adapter, and their actions pass through Stonic's review controls.
- **Native Windows shell:** the adapter finds Git Bash from the actual Git installation, including `D:\Program Files\Git`, rather than assuming Git lives on C:.
- **Hermes sessions and memory:** task sessions use Hermes SessionDB. The recovered `stonic-memory` provider connects to the same Memory Core through an authenticated loopback bridge. Sharing and automatic-capture settings gate bridge operations. Native task sessions are stored under `data/workspace/hermes-agent/state.db` when first used.
- **Accurate completion:** a declined or failed last action, or a local planner response requiring more information, cannot be converted into a successful Hermes completion merely because the model returned final text.
- **Readiness:** Hermes settings distinguish an installed runtime from a verified task. They show session-store, memory-bridge, native-shell and discovered-tool information. Local awareness speech is accepted through the existing consent and quiet-state checks.

## Verification

Evidence is under `data/validation`:

- `settings-connection-repair-20261106.json` / `.png`: actual composer, root Review, settings footer saving 96 tokens, all 19 added sections in the same pane, and a visibly rendered revision in the original Visual Hub.
- `connected-brain-smoke-20261106.json`: the installed Qwen model recalled typed chat context during a voice-brain turn; real Hermes read and summarized an approved temporary file; the result linked back to that conversation. Zero external model requests were attempted through the Stonic provider adapter. This run took approximately 42 seconds overall, including model/runtime startup and multiple requests; it is not a per-reply latency benchmark.
- `brain-connection-repair-20261106.json`: final aggregate results and desktop deployment checks.

The real native-tool test separately denied a write, verified no file was created, approved a native read, checked its real contents, verified Hermes SessionDB, and confirmed Memory Core received task turns. It discovered 28 native tool schemas in the isolated configuration on this PC. Discovery is not a claim that every optional integration is configured.

The JavaScript suite, original interface browser workflows, offline chat browser workflows, voice task review, interruption, remote voice, read-aloud, TTS queue/drain, TTS retry and clap checks were exercised. Test profiles and files were isolated from the owner's data; microphone capture and live messaging/calling were not used.

## Practical limits

- Original Stonic listening/speaking still uses Gemini and requires internet, a working key, supported models and provider availability. Local Qwen supplies the answering brain. This repair does not replace Gemini with a complete offline speech stack.
- The real voice-brain check above exercised text-to-answer continuity, not a physical microphone-to-speaker call. Room acoustics and live-provider speech acceptance still need a live listening test.
- Optional MCP servers, apps and provider-dependent native tools need their own configuration. Stonic's isolated Hermes home does not silently copy the standalone Hermes account/configuration from elsewhere on the PC.
- Qwen 1.7B retains a small context and output budget for this machine. Complex task planning and multilingual transcription quality are not guaranteed by connecting tools.
- Automatic model-based memory digestion remains paused offline; local turn storage and recall remain available according to sharing/capture settings.

The original installed Stonic application and its hosted services were not modified. Source backups are in `backups/brain-connection-repair-20261106`.
