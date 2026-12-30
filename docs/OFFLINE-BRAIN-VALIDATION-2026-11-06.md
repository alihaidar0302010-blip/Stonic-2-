# Stonic 2 — local validation, 6 November 2026

Final result: all local validation gates passed after correcting a real arithmetic failure. Build 0.1.3, revision offline-brain-20261106; restored interface 3.1.19.

## Results

| Gate | Final result |
| --- | --- |
| JavaScript syntax | 153 files passed |
| Stonic JavaScript regressions | 317 passed, 0 failed |
| Python voice regressions | 49 passed, 0 failed |
| Browser workflows | 5 scripts passed: settings/phone pairing, audio/camera/lock cleanup, embedded God’s Eye, restored UI, and offline settings/streaming |
| God’s Eye ordinary unit checks | 9,094 passed, 0 failed, 11 upstream skips on this Windows run |
| God’s Eye allocation checks | 15 passed, 0 failed |
| Map import and package boundaries | Passed; import check covered 1,039 modules and 80 portable entries |
| Actual local brain scenarios | 7 passed; 0 external provider requests |

Total automated unit checks passed: **9,475**, plus the browser workflows and actual-model scenarios. The 11 upstream skips cover platform-specific launcher and symlink cases; they are not counted as passes.

## Failure found and corrected

The initial actual-model check produced **361** instead of **391** for 17 × 23 after a long, noisy mixed-script history. The initial complete validation command therefore failed at that check.

Stonic now computes supported explicit two-number arithmetic with an exact local calculator. It uses integer fractions for decimal input, handles division by zero, and does not evaluate code. Results are tagged as calculator output and report no model tokens. The underlying Qwen weights were not changed. Health checks and CPU benchmarks explicitly exercise the model rather than the calculator.

After this change, all Stonic regressions, all browser workflows, and the actual offline-brain scenarios were rerun successfully. The already-passed voice and map code was unchanged and did not need a duplicate run. The real long-history inference check remains separate from arithmetic, requires nonzero model tokens, and verified the context budget.

## Actual engine checks

| Scenario | Observed answer | End-to-end time |
| --- | --- | --- |
| exact offline arithmetic through Stonic chat | 17 × 23 = 391. | 0.00 s |
| same-chat recall | Your project code is Cedar42. | 1.34 s |
| Urdu | سلام عليكم! | 0.86 s |
| cancel and recover actual inference | recovered | 0.56 s |
| arithmetic stays exact despite noisy history | 391 | 0.00 s |
| real model handles bounded mixed-script history | Cedar42. | 29.54 s |
| unload and automatic reload | ready | 3.87 s |

These are short synthetic checks on this PC, not guaranteed response times. The long-history case contained 1,732 input tokens and took about 30 seconds. A fresh chat and short replies are faster. This small CPU model still has normal reasoning and factual limitations; passing the tests does not prove every free-form answer correct.

## Installed brain

- Model: Qwen3 1.7B, Q4_K_M; file size 1,107,409,472 bytes.
- Source: unsloth/Qwen3-1.7B-GGUF, pinned revision d7f544eead698dbd1f15126ef60b45a1e1933222.
- Verified model SHA-256: b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897.
- Runtime: llama.cpp b12110, Windows CPU build, commit cd959bae9. GPU offload is disabled.
- CPU: Intel i5-4570; RAM: 12 GB. Observed warm runner memory was about 2.1 GB.
- Balanced setting: 3 CPU threads, 2,048-token context, 160-token maximum reply. The model stays loaded while Stonic is open and loads again if unloaded before the next non-calculator question.
- Files are under D:/Stonic 2/models/local-brain and D:/Stonic 2/runtime/local-brain. Apache-2.0 and MIT license notices are saved beside the components.
- Controls: Settings → Offline brain. Saved online providers and task credentials remain separate.

This restores offline text conversation and reasoning. Voice, live research, image analysis, and advanced task execution continue to use their selected engines. Tests use isolated profiles and fixtures; physical microphone/speaker behavior and live hosted providers are separate acceptance checks.

## Evidence and rerun

- Initial complete run, including passing voice/map gates and the arithmetic failure: D:/Stonic 2/data/validation/stonic-all-local-validation-20261106.log.
- Corrected Stonic, browser, and actual-model run: D:/Stonic 2/data/validation/stonic-corrected-local-validation-20261106.log.
- Structured results: data/benchmarks/offline-corrected-checks-20261106.json and data/benchmarks/offline-brain-smoke-20261106.json.
- CPU comparison: data/benchmarks/offline-brain-20261106.json; 12 short model checks across 2, 3, and 4 threads.
- Rerun the entire local battery from the project folder: npm run verify:all.

## Desktop activation

After all validation gates passed, the tested Stonic 2 desktop build was started and its conversation brain was saved as offline. The runner reported ready; the model replied “Hello, I’m Stonic.” in 1.35 seconds. Saved online-provider metadata was unchanged. The Stonic 2 window was confirmed visible. Activation evidence: data/validation/offline-brain-activation-20261106.json.
