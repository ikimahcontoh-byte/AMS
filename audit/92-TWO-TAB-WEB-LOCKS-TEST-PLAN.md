# Audit #92 — Real two-tab Web Locks verification plan

**Date:** 2026-12-28  
**Mode:** TEST PLAN / READ-ONLY with respect to application source  
**Target PR:** #17  
**Target commit under test:** `1f243e74ec0c30700be1a8563e458e4d51043a52`  
**Application files changed:** none

## 1. Purpose

Audit #91 found that unit tests verify Web Locks API invocation but do not prove mutual exclusion between two independent browser contexts. This document defines a staging-only browser test that exercises the real browser Web Locks implementation with two tabs.

## 2. Execution boundary

The user executed the tests in the AMS staging Codespaces environment using Playwright Chromium `161.0.8219.4`. The test harness used two independent pages/tabs in one browser context and same origin. **Tests A, B, and C passed** based on the terminal output supplied by the user. These results establish the tested Chromium/Codespaces environment only; they do not establish Android 9, Android 14, or desktop Chrome compatibility. Test D was subsequently executed and passed as a characterization of the current behavior.

Run only against the AMS staging Vite app and staging browser origin. Do not run against `banyu-ams.pages.dev`, production GAS, production Sheets, or a production browser profile.

Use two tabs in the same browser profile and same origin. Web Locks are origin-scoped; two different browser profiles or different forwarded origins do not contend for the same lock.

## 3. Preconditions

1. Start the staging app in the existing Codespace with its staging-only `VITE_GAS_WEBAPP_URL`.
2. Open the exact same forwarded HTTPS origin in Tab A and Tab B.
3. Confirm both tabs report `typeof navigator.locks?.request === 'function'`.
4. Open DevTools Console in both tabs.
5. In each tab, import the Vite source module:
   ```js
   const offline = await import('/src/utils/offlineSync.ts');
   ```
6. Use a unique test username and unique test customer/action IDs. Do not reuse actual customer records.
7. Keep the test offline for enqueue-only cases. For flush cases, stub `window.fetch` in the sending tab so no request reaches GAS.

## 4. Test A — storage lock blocks a second tab

In Tab A, acquire the real lock and hold it briefly:

```js
window.__amsLockAStarted = false;
window.__amsReleaseLockA = null;
window.__amsLockAHold = new Promise(resolve => { window.__amsReleaseLockA = resolve; });
window.__amsLockATask = navigator.locks.request('air-offline-storage', async () => {
  window.__amsLockAStarted = true;
  await window.__amsLockAHold;
});
```

Wait until `window.__amsLockAStarted === true`.

In Tab B:

```js
window.__amsLockBEntered = false;
window.__amsLockBTask = navigator.locks.request('air-offline-storage', async () => {
  window.__amsLockBEntered = true;
});
```

Before releasing Tab A, verify `window.__amsLockBEntered === false`. Then in Tab A run:

```js
window.__amsReleaseLockA();
await window.__amsLockATask;
```

In Tab B, await `window.__amsLockBTask` and verify `window.__amsLockBEntered === true`.

**Pass criteria:** Tab B cannot enter the callback until Tab A releases the same named exclusive lock.

## 5. Test B — concurrent enqueue does not lose either item

1. In both tabs, set the same test owner and period:
   ```js
   offline.setOfflineContext({ username: 'ams-lock-test', periode: 'Desember 2026' });
   ```
2. Ensure the browser is offline, or pass an undefined token to force the enqueue path. Use the valid staging GAS URL configured for this Codespace.
3. In both tabs, call `sendOrQueueActionWithResult(STAGING_GAS_URL, undefined, payload)` at nearly the same time, using distinct IDs such as `LOCK-A-<unique>` and `LOCK-B-<unique>`.
4. Read `localStorage.getItem('air_system_offline_queue_v1')` in either tab and parse it.

**Pass criteria:** both unique items exist exactly once, with their original owner and payload intact. No queue item belonging to a different user is modified.

## 6. Test C — enqueue during a flush is preserved

1. Seed a single test queue item using the existing module's supported storage format and confirm it appears in `offline.loadOfflineQueue()`.
2. In Tab A, stub `window.fetch` to return a promise that remains pending until manually released. The stub must return a success-shaped JSON response only after release.
3. Start `offline.flushOfflineActions(STAGING_GAS_URL, 'test-token')` in Tab A.
4. Wait until the stubbed fetch has started. The request is intercepted locally and must not reach GAS.
5. In Tab B, enqueue a second unique item using the no-token path.
6. Release Tab A's fetch response.
7. Inspect the queue in either tab.

**Pass criteria:** the flushed item is removed after success and the item enqueued by Tab B remains exactly once.

## 7. Test D — clear/reset during an in-flight flush (behavior decision)

This test characterizes F-91-02; it is not currently a pass/fail requirement because product behavior has not been decided.

1. Seed one test item.
2. In Tab A, start flush with a fetch stub held pending.
3. In Tab B, call `await offline.clearOfflineQueue(false)`.
4. Verify the local queue is empty before releasing the fetch.
5. Release the fetch with a success response.
6. Inspect the final queue and record whether the already-started request completed.

**Expected current behavior:** clear empties local storage, but it does not cancel the request already sent by Tab A. The queue should remain empty after the response because the later queue update rereads current storage. This test must not be used with a real GAS request.

**Observed behavior / recommendation:** clear/reset clears pending local work but does not cancel a request that has already begun. Keep this behavior for Wave 1 unless a separately approved product requirement calls for stronger cancellation semantics. A browser cannot reliably unsend a request already received by the server.

## 8. Evidence to record

For each test, record:
- device / OS / browser version;
- staging origin (do not publish credentials or GAS URL);
- pass/fail;
- console errors;
- queue item IDs and counts before/after;
- whether Web Locks API was available.

Test on Android 9 + Chrome 138, Android 14 + Chrome, and desktop Chromium. A desktop-only pass does not establish Android compatibility.

## 9. Execution results (2026-12-28)

| Test | Result | Evidence supplied by user |
|---|---|---|
| A — storage lock mutual exclusion | **PASS** | Web Locks available = `true`; Tab B remained blocked while Tab A held `air-offline-storage` = `true`; Tab B entered after release = `true`. |
| B — concurrent enqueue | **PASS** | Both enqueue results were `queued`; each unique item appeared once; total queue count = `2`; test items were cleaned while preserving other queue entries. |
| C — enqueue during in-flight flush | **PASS** | Tab A flush was held in-flight; Tab B enqueue returned `queued`; item B remained present during flush; flush synced exactly one item; item A remaining = `0`; item B remaining = `1`; test items were cleaned while preserving other queue entries. |
| D — clear during in-flight flush | **PASS (current behavior characterized)** | Fetch was held in-flight = `true`; queue empty immediately after clear = `true`; flush result = `1` after releasing the held response; final queue count = `0`. The already-started request completed, but its item was not reinserted into the local queue. |

Runtime used Playwright Chromium `161.0.8219.4` in Codespaces. This is not a substitute for real-device verification. No evidence has yet been supplied for Android 9 Chrome 138, Android 14 Chrome, or desktop Chrome installed outside the Codespaces runner.

## 10. Exit criteria

Tests A–D are now verified/characterized in the Codespaces Playwright Chromium environment. Test D confirms that clearing the local queue does not cancel a request already in flight; after that request completes, its item is not reinserted into the local queue. **Recommendation:** retain this behavior for Wave 1 and document the limitation; do not add cancellation semantics without a separate product requirement, because a request already received by the server cannot reliably be unsent and local cancellation could misrepresent server-side transaction state. Do not mark cross-device runtime verification complete until Tests A–C also pass on Android 9 + Chrome 138, Android 14 + Chrome, and desktop Chromium/Chrome.

No application source, GAS, Sheets, Drive, schema, billing, auth, CI, or deployment changes are authorized by this test plan.
