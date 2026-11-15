'use strict';
// Focused mock tests for the shared txRun retry wrapper.
// Mock-based only — these do NOT verify emulator behavior.

const { test } = require('node:test');
const assert = require('node:assert');
const { txRun, EconomyError } = require('./domain.cjs');

/** Minimal fake db whose runTransaction invokes fn with a tx that records writes. */
function fakeDb(runTransactionImpl) {
  return { runTransaction: runTransactionImpl };
}

/** Build a tx object that buffers writes; commit applies them to the store. */
function makeTx(store) {
  const writes = [];
  return {
    writes,
    _commit() { writes.forEach(w => w()); },
    get: async (ref) => ({ exists: store.has(ref.path), data: () => structuredClone(store.get(ref.path)) }),
    create: (ref, val) => writes.push(() => { assert(!store.has(ref.path), 'create must not overwrite'); store.set(ref.path, structuredClone(val)); }),
    set: (ref, val) => writes.push(() => store.set(ref.path, structuredClone(val))),
    update: (ref, val) => writes.push(() => store.set(ref.path, { ...store.get(ref.path), ...structuredClone(val) })),
    delete: (ref) => writes.push(() => store.delete(ref.path)),
  };
}

/** Run fn with a committed tx (writes applied on success). */
async function runCommitted(store, fn) {
  const tx = makeTx(store);
  const result = await fn(tx);
  tx._commit();
  return result;
}

// --- error fixtures (code is numeric, matching the Firestore Admin SDK) -------
const RETRYABLE = Object.assign(new Error('Transaction is invalid or closed.'), { code: 3 });
// distinct object, same code+message — to prove FIRST error is preserved
const RETRYABLE_FIRST = Object.assign(new Error('Transaction is invalid or closed.'), { code: 3 });
const NON_RETRYABLE = new Error('Some other firestore error');                    // no code
const PERMISSION_DENIED = Object.assign(new Error('Permission denied.'), { code: 7 });
// code 3 (INVALID_ARGUMENT) but a DIFFERENT message — must not be retried
const INVALID_ARG_EXPIRED = Object.assign(new Error('transaction has expired.'), { code: 3 });
const INVALID_ARG_FIELD = Object.assign(new Error('Field value is invalid.'), { code: 3 });
// SAME message "transaction is invalid or closed" but DIFFERENT code — must not be retried
const SAME_MSG_OTHER_CODE = Object.assign(new Error('Transaction is invalid or closed.'), { code: 10 });
// EconomyError: string code (business/security failure) — must not be retried
const BUSINESS = new EconomyError('profile-not-found');

test('txRun retries on transient code 3 "Transaction is invalid or closed" and succeeds', async () => {
  let attempts = 0;
  const db = fakeDb(async (fn) => {
    attempts++;
    if (attempts < 3) throw RETRYABLE;
    return runCommitted(new Map(), fn);
  });
  const result = await txRun(db, async (tx) => {
    tx.set({ path: 'a' }, { v: 1 });
    return 'ok';
  }, { backoffMs: 0 });
  assert.equal(result, 'ok');
  assert.equal(attempts, 3);
});

test('txRun exhausts after 5 retries (6 total attempts) and throws the FIRST transient error', async () => {
  // Each attempt throws a distinct object so we can prove WHICH one is preserved.
  const errors = Array.from({ length: 6 }, (_, i) =>
    Object.assign(new Error('Transaction is invalid or closed.'), { code: 3, marker: `attempt-${i}` }));
  let attempts = 0;
  const db = fakeDb(async () => {
    attempts++;
    throw errors[attempts - 1];
  });
  await assert.rejects(
    () => txRun(db, async () => 'never', { backoffMs: 0 }),
    (err) => {
      assert.equal(err, errors[0], 'must preserve the FIRST transient error that triggered retries');
      assert.equal(err.marker, 'attempt-0');
      assert.equal(err.code, 3);
      assert.match(err.message, /transaction is invalid or closed/i);
      return true;
    },
  );
  assert.equal(attempts, 6, 'must stop at 5 retries (6 total attempts)');
});

test('txRun does not retry an error with no code — propagates immediately', async () => {
  let attempts = 0;
  const db = fakeDb(async () => {
    attempts++;
    throw NON_RETRYABLE;
  });
  await assert.rejects(
    () => txRun(db, async () => 'never', { backoffMs: 0 }),
    (err) => { assert.equal(err, NON_RETRYABLE); return true; },
  );
  assert.equal(attempts, 1, 'no-code error must not be retried');
});

test('txRun does not retry code 3 with a DIFFERENT message (transaction has expired)', async () => {
  let attempts = 0;
  const db = fakeDb(async () => {
    attempts++;
    throw INVALID_ARG_EXPIRED;
  });
  await assert.rejects(
    () => txRun(db, async () => 'never', { backoffMs: 0 }),
    (err) => { assert.equal(err, INVALID_ARG_EXPIRED); assert.equal(err.code, 3); return true; },
  );
  assert.equal(attempts, 1, 'INVALID_ARGUMENT with a non-matching message must not be retried');
});

test('txRun does not retry code 3 with a DIFFERENT message (invalid field value)', async () => {
  let attempts = 0;
  const db = fakeDb(async () => {
    attempts++;
    throw INVALID_ARG_FIELD;
  });
  await assert.rejects(
    () => txRun(db, async () => 'never', { backoffMs: 0 }),
    (err) => { assert.equal(err, INVALID_ARG_FIELD); assert.equal(err.code, 3); return true; },
  );
  assert.equal(attempts, 1, 'INVALID_ARGUMENT with a non-matching message must not be retried');
});

test('txRun does not retry the SAME message with a DIFFERENT code (code 10 ABORTED)', async () => {
  let attempts = 0;
  const db = fakeDb(async () => {
    attempts++;
    throw SAME_MSG_OTHER_CODE;
  });
  await assert.rejects(
    () => txRun(db, async () => 'never', { backoffMs: 0 }),
    (err) => { assert.equal(err, SAME_MSG_OTHER_CODE); assert.equal(err.code, 10); return true; },
  );
  assert.equal(attempts, 1, 'same message with a different code must not be retried');
});

test('txRun does not retry a permission-denied error (code 7)', async () => {
  let attempts = 0;
  const db = fakeDb(async () => {
    attempts++;
    throw PERMISSION_DENIED;
  });
  await assert.rejects(
    () => txRun(db, async () => 'never', { backoffMs: 0 }),
    (err) => { assert.equal(err, PERMISSION_DENIED); assert.equal(err.code, 7); return true; },
  );
  assert.equal(attempts, 1, 'permission error must not be retried');
});

test('txRun does not retry EconomyError (business/security, string code)', async () => {
  let attempts = 0;
  const db = fakeDb(async () => {
    attempts++;
    throw BUSINESS;
  });
  await assert.rejects(
    () => txRun(db, async () => 'never', { backoffMs: 0 }),
    (err) => { assert.equal(err, BUSINESS); assert.ok(err instanceof EconomyError); assert.notEqual(err.code, 3); return true; },
  );
  assert.equal(attempts, 1, 'EconomyError (string code) must not be retried');
});

test('txRun retry is idempotent — re-reads receipt and returns saved result, no duplicate writes', async () => {
  // Pre-existing receipt in the store (simulating a prior committed attempt).
  const store = new Map();
  store.set('user_meta/u/economy_receipts/op1', { fingerprint: 'fp', result: { type: 'summon', card: { rarity: 'legendary' } } });

  let attempts = 0;
  const db = fakeDb(async (fn) => {
    attempts++;
    if (attempts === 1) throw RETRYABLE_FIRST;
    return runCommitted(store, fn);
  });

  const result = await txRun(db, async (tx) => {
    const receipt = await tx.get({ path: 'user_meta/u/economy_receipts/op1' });
    if (receipt.exists) return receipt.data().result;
    tx.create({ path: 'user_meta/u/economy_receipts/op1' }, { fingerprint: 'fp', result: { type: 'summon' } });
    return { type: 'summon' };
  }, { backoffMs: 0 });

  assert.deepEqual(result, { type: 'summon', card: { rarity: 'legendary' } }, 'retry must return the saved receipt result');
  assert.equal(attempts, 2, 'one transient failure then success');
  assert.deepEqual(store.get('user_meta/u/economy_receipts/op1'), { fingerprint: 'fp', result: { type: 'summon', card: { rarity: 'legendary' } } });
});

test('txRun retry with no pre-existing receipt applies the write once on success', async () => {
  const store = new Map();
  let attempts = 0;
  const db = fakeDb(async (fn) => {
    attempts++;
    if (attempts === 1) throw RETRYABLE;
    return runCommitted(store, fn);
  });
  const result = await txRun(db, async (tx) => {
    const receipt = await tx.get({ path: 'user_meta/u/economy_receipts/op1' });
    if (receipt.exists) return receipt.data().result;
    tx.create({ path: 'user_meta/u/economy_receipts/op1' }, { fingerprint: 'fp', result: { type: 'summon' } });
    return { type: 'summon' };
  }, { backoffMs: 0 });
  assert.deepEqual(result, { type: 'summon' });
  assert.equal(attempts, 2);
  assert.deepEqual(store.get('user_meta/u/economy_receipts/op1'), { fingerprint: 'fp', result: { type: 'summon' } });
});

test('txRun applies bounded linear backoff between attempts', async () => {
  const delays = [];
  const origSetTimeout = global.setTimeout;
  global.setTimeout = (fn, ms) => { delays.push(ms); origSetTimeout(fn, 0); return { unref() {}, ref() {} }; };
  try {
    let attempts = 0;
    const db = fakeDb(async () => {
      attempts++;
      throw RETRYABLE;
    });
    await assert.rejects(() => txRun(db, async () => 'never', { backoffMs: 50 }), RETRYABLE);
    assert.equal(attempts, 6, '5 retries = 6 total attempts');
    // 5 backoffs between 6 attempts: 50, 100, 150, 200, 250
    assert.deepEqual(delays, [50, 100, 150, 200, 250]);
  } finally {
    global.setTimeout = origSetTimeout;
  }
});
