# Confirmed bug fixes — 5 November 2026

The restoration review identified unfinished features and behavioral defects. This change fixes reproduced defects; it does not claim that automatic update installation, private services, all Hermes tools, or every original specialized visual is restored.

## Browser tools

- `wait_download` now waits without clicking, accepts queued downloads that were already triggered, and removes its event listeners on cancellation or failure. `download` retains its explicit click behavior. Saved download names include unique IDs.
- Selector queries now return all bounded matches instead of silently applying `.first()`.
- New snapshots clear old element-reference attributes before assigning visible references. Hidden elements no longer retain duplicate references and break subsequent clicks.
- Concurrent requests share a single browser startup. Closing an old context cannot clear a replacement context. Browser closure is recovered on the next request; actions are not silently replayed.
- Cancellation is checked before tab/launch operations, and shutdown waits for any pending launch so it cannot leave a new browser behind.
- Closing a tab preserves the selected remaining tab and recreates an empty page when necessary.

Browser tests launch a headless browser with a temporary profile against a loopback fixture server. They do not use the owner's browser profile, accounts, or remote websites. Production continues to use the separate reviewed Edge profile.

## Agent Town

- A startup failure before task creation no longer permanently poisons the idempotency key. A retry can start once; requests with an existing task still cannot duplicate it.
- A task that finishes starting after the gateway closes or becomes locked is stopped instead of being left untracked.
- Saved session metadata uses the model recorded on its actual task rather than replacing it with today's default model.

## Update downloads

- Interrupted or checksum-failing downloads remove their own temporary archive and preserve any previously verified archive.
- Unique, exclusively created temporary files prevent concurrent downloads from writing into the same partial file.
- The manifest validator requires a hexadecimal SHA-256 value, a valid HTTPS archive address without embedded credentials, and a bounded numeric version. Signature verification remains required during update checks.
- Installation remains manual after verification/download; no automatic installer, rollback system, or published feed was added.

## Verification

- Baseline tests reproduced the browser query/reference/download/launch/cancellation defects, update cleanup and checksum-validation defects, and all three Agent Town defects before fixes.
- Final JavaScript suite: **283 passed, 0 failed**.
- Original workspace/phone browser workflow check: passed.
- JavaScript syntax checks: **131 files passed**.
- Runtime provider calls, real microphone/phone audio, and installation from a live release feed were not exercised by these tests.

Original versions of changed source files are preserved under the staging folder `C:\Users\laalh\AppData\Local\Temp\stonic-bugfix-20261105\originals`.
