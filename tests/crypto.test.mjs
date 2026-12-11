import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createUserKey, unwrapUserKey, encryptField, decryptField, isEncrypted, checkPassphrase, keyWrapData, cellData,
  PBKDF2_ITERATIONS, PBKDF2_MIN_ITERATIONS, PBKDF2_MAX_ITERATIONS, MIN_PASSPHRASE_LENGTH, KEY_WRAP_CONTEXT,
} from '../site/js/crypto.mjs';

const PASS = 'test passphrase (synthetic)';
const OWNER = 'demo';
const made = await createUserKey(PASS, OWNER);
const at = (responseId, fieldId, sheet = 'demo') => ({ sheet, responseId, fieldId });

test('the wrapped key holds no clear key and uses PBKDF2-SHA256 with 600000 iterations', async () => {
  assert.equal(PBKDF2_ITERATIONS, 600000);
  assert.equal(made.wrapped.kdf.iterations, 600000);
  assert.equal(made.wrapped.kdf.hash, 'SHA-256');
  assert.equal(made.wrapped.version, 2);
  assert.equal(made.key.extractable, false);
  assert.deepEqual([...made.key.usages].sort(), ['decrypt', 'encrypt']);
  await assert.rejects(globalThis.crypto.subtle.exportKey('raw', made.key));
  assert.deepEqual(Object.keys(made.wrapped).sort(), ['created', 'kdf', 'key', 'kind', 'version', 'wrap', 'wrappedKey']);
});

test('wrap and unwrap with the passphrase: the unwrapped key opens what the first key sealed', async () => {
  const cell = await encryptField(made.key, at('r1', 'mood'), 4);
  const again = await unwrapUserKey(JSON.parse(JSON.stringify(made.wrapped)), PASS, OWNER);
  assert.equal(await decryptField(again, at('r1', 'mood'), cell), 4);
});

test('a wrong passphrase fails', async () => {
  await assert.rejects(unwrapUserKey(made.wrapped, 'wrong passphrase', OWNER), /wrong passphrase/);
});

test('H8: the key wrap binds its additional data and owner; another owner cannot open it', async () => {
  assert.equal(KEY_WRAP_CONTEXT, 'health-check/user-key/v1');
  assert.equal(keyWrapData('demo'), 'health-check/user-key/v1\ndemo');
  assert.equal(made.wrapped.wrap.additionalData, KEY_WRAP_CONTEXT);
  const mine = await createUserKey(PASS, 'google-sub-0001');
  await assert.rejects(unwrapUserKey(mine.wrapped, PASS, 'google-sub-0002'), (e) => e.code === 'key_open_failed');
  await assert.rejects(unwrapUserKey(mine.wrapped, PASS, 'demo'), (e) => e.code === 'key_open_failed');
  assert.ok(await unwrapUserKey(mine.wrapped, PASS, 'google-sub-0001'));
  await assert.rejects(createUserKey(PASS, ''), (e) => e.code === 'owner_missing');
  await assert.rejects(unwrapUserKey(mine.wrapped, PASS), (e) => e.code === 'owner_missing');
  // A wrap made without the additional data does not open.
  const tampered = { ...mine.wrapped, wrap: { ...mine.wrapped.wrap, additionalData: 'something else' } };
  await assert.rejects(unwrapUserKey(tampered, PASS, 'google-sub-0001'), (e) => e.code === 'wrap_unknown');
});

test('H6: the passphrase needs at least 12 characters, with a clear message', async () => {
  assert.equal(MIN_PASSPHRASE_LENGTH, 12);
  for (const p of ['', 'short', '12345678901']) {
    assert.throws(() => checkPassphrase(p), (e) => /passphrase/.test(e.message) && ['passphrase_missing', 'passphrase_too_short'].includes(e.code));
    await assert.rejects(createUserKey(p, OWNER), /passphrase/);
  }
  assert.throws(() => checkPassphrase('abcdefghijk'), /at least 12 characters/);
  assert.doesNotThrow(() => checkPassphrase('abcdefghijkl'));
});

test('HC-1: unwrapUserKey refuses PBKDF2 iterations outside 600000 to 2000000', async () => {
  assert.equal(PBKDF2_MIN_ITERATIONS, 600000);
  assert.equal(PBKDF2_MAX_ITERATIONS, 2000000);
  for (const iterations of [1, 1000, 599999, 2000001, 1e9, 600000.5, '600000', null, undefined, NaN]) {
    const bad = { ...made.wrapped, kdf: { ...made.wrapped.kdf, iterations } };
    await assert.rejects(unwrapUserKey(bad, PASS, OWNER), (e) => e.code === 'kdf_iterations', String(iterations));
  }
  const otherHash = { ...made.wrapped, kdf: { ...made.wrapped.kdf, hash: 'SHA-1' } };
  await assert.rejects(unwrapUserKey(otherHash, PASS, OWNER), (e) => e.code === 'kdf_unknown');
  // Inside the bounds the count is honoured: 2000000 is accepted (and fails only because the key was made with 600000).
  const top = { ...made.wrapped, kdf: { ...made.wrapped.kdf, iterations: 2000000 } };
  await assert.rejects(unwrapUserKey(top, PASS, OWNER), (e) => e.code === 'key_open_failed');
});

test('confidential field encrypt and decrypt, with base64 and a fresh iv', async () => {
  for (const v of [0, 14, 7.5, true, false, 'most_days']) {
    const cell = await encryptField(made.key, at('r1', 'alcohol_units'), v);
    assert.ok(isEncrypted(cell));
    assert.match(cell, /^enc2:[A-Za-z0-9+/=]{16}:[A-Za-z0-9+/=]+$/);
    assert.equal(await decryptField(made.key, at('r1', 'alcohol_units'), cell), v);
  }
  const a = await encryptField(made.key, at('r1', 'smoking'), true), b = await encryptField(made.key, at('r1', 'smoking'), true);
  assert.notEqual(a, b);
});

test('H4: a cell moved to another column, row or sheet fails to decrypt, as does another key', async () => {
  assert.equal(cellData(at('r1', 'mood', 'sheet-1')), 'health-check/cell/v1\nsheet-1\nr1\nmood');
  const cell = await encryptField(made.key, at('r1', 'alcohol_units', 'sheet-1'), 10);
  assert.equal(await decryptField(made.key, at('r1', 'alcohol_units', 'sheet-1'), cell), 10);
  await assert.rejects(decryptField(made.key, at('r1', 'mood', 'sheet-1'), cell), (e) => e.code === 'cell_open_failed');
  await assert.rejects(decryptField(made.key, at('r2', 'alcohol_units', 'sheet-1'), cell), (e) => e.code === 'cell_open_failed');
  await assert.rejects(decryptField(made.key, at('r1', 'alcohol_units', 'sheet-2'), cell), (e) => e.code === 'cell_open_failed');
  await assert.rejects(decryptField(made.key, at('r1', 'alcohol_units', 'demo'), cell), (e) => e.code === 'cell_open_failed');
  const other = await createUserKey('another test passphrase', OWNER);
  await assert.rejects(decryptField(other.key, at('r1', 'alcohol_units', 'sheet-1'), cell));
  await assert.rejects(encryptField(made.key, { sheet: 'demo', fieldId: 'mood' }, 1), (e) => e.code === 'cell_context_missing');
});
