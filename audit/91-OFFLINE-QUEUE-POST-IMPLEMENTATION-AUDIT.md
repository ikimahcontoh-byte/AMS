# Audit #91 — Post-implementation review: offline queue storage locking

**Date:** 2026-12-28  
**Mode:** STRICT READ-ONLY review of application code; documentation artifact only  
**Reviewed commit:** `93dfd17991d4f9a51a7977b05fa8edf3d241c70e`  
**PR:** #17 — `audit/ai-studio-latest-comparison`

## Scope

Reviewed the current implementation in:

- `src/utils/offlineSync.ts`
- `src/App.tsx`
- `src/utils/__tests__/coreLogic.test.ts`

Focus: lock ordering/deadlock, queue and dead-letter read-modify-write coverage, async call sites, stale snapshots, flush/network separation, and offline-photo reference cleanup.

## Results

### PASS — no nested storage-lock deadlock found in reviewed paths

- `reportRejected`, enqueue, `updateQueue`, and both clear functions acquire `air-offline-storage`.
- The reviewed call graph does not call another function that reacquires `air-offline-storage` from inside a held storage-lock callback.
- Flush takes `air-offline-flush` and acquires/releases `air-offline-storage` only for queue snapshot selection and individual mutations. The network fetch is outside the storage lock.
- `reportRejected` releases its storage lock before the caller separately invokes `updateQueue`; no nested acquisition is introduced there.

### PASS — internal queue/dead-letter mutations are serialized

- Enqueue reads the current queue after acquiring the storage lock and writes the appended result while still holding it.
- `updateQueue` rereads the latest queue inside the lock before applying item removals or retry metadata.
- Dead-letter insertion and both clear operations perform their read-modify-write while holding the same storage lock.
- All internal `saveOfflineQueue` call sites in the reviewed module are reached from these locked paths.
- App.tsx awaits both async clear functions in the reset flow and awaits dead-letter clearing before refreshing the displayed count and pulling server data. No other App.tsx call sites of these clear APIs were found.

### PASS — photo cleanup remains reference-aware

- Cleanup checks references across queue, dead-letter, meter cache, active references, and optional extra references.
- If reference state cannot be read safely, cleanup retains the candidate photos.
- Enqueue and rejection/clear paths perform reference checks after the relevant storage mutation. IndexedDB deletion remains asynchronous and is not awaited; this is inherited cleanup behavior and should be exercised in device tests.

## Findings / limitations

### F-91-01 — Web Locks test verifies invocation, not real cross-context mutual exclusion
**Severity:** MEDIUM (verification gap; not a demonstrated production defect)

The added Web Locks test supplies a mock whose `request` method immediately invokes the callback. It confirms that `air-offline-flush` and `air-offline-storage` are requested, but it does not model two tabs contending for the same named lock, queueing order, or exclusive ownership. The deterministic interleaving regression test exercises the same-context fallback mutex, not actual browser Web Locks behavior.

**Required verification:** run a real two-tab browser test on Android 9 / Chrome 138, Android 14, and desktop. Hold a storage lock in tab A, initiate enqueue/flush/clear in tab B, and verify B's callback does not enter until A releases the lock; then verify the final queue and photo references.

### F-91-02 — Flush snapshot can become stale if a separate clear/reset occurs during an in-flight request
**Severity:** LOW / operational edge case; needs explicit behavior decision

Flush snapshots the current account's queue once, then processes that snapshot. A separate clear/reset operation can mutate the queue while a network request is in flight because clear operations use the storage lock but do not acquire the flush lock. Subsequent `updateQueue` rereads current storage, so it will not overwrite newly enqueued items; however, the already-snapshotted request may still complete after the clear action. This does not reintroduce the original stale-write/lost-enqueue defect, but it means clear/reset is not a cancellation barrier for an already-started network request.

**Recommendation:** before changing code, define whether a user-initiated clear/reset must cancel/prevent any already-started queue send. If yes, design a coordinated flush-cancellation/clear protocol and add a deterministic test. Do not hold the storage lock across network requests.

### F-91-03 — no-Web-Locks fallback remains same-context only
**Severity:** MEDIUM (known platform limitation)

The Promise mutex serializes operations only within one JavaScript context. It cannot coordinate separate tabs when Web Locks is unavailable. This limitation is correctly documented in code and PR #17. Do not treat fallback tests as proof of cross-tab safety.

## Overall verdict

**PASS WITH LIMITATIONS — no new blocking deadlock or unawaited clear-call defect found in the reviewed paths.** The original stale-snapshot enqueue race is addressed by rereading under a shared storage lock. Automated CI success does not establish real multi-tab Web Locks behavior or Android runtime compatibility.

## Guardrails retained

- No code changes made by this audit.
- No GAS, Google Sheets, Drive, Script Properties, schema, billing, authentication, CI, or production changes.
- PR #17 remains open, draft, and unmerged.
