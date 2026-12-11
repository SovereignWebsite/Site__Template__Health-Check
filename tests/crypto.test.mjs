import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUserKey, unwrapUserKey, encryptField, decryptField, isEncrypted, PBKDF2_ITERATIONS } from '../site/js/crypto.mjs';

const PASS = 'test passphrase (synthetic)';
const made = await createUserKey(PASS);

test('the wrapped key holds no clear key and uses PBKDF2-SHA256 with 600000 iterations', async () => {
  assert.equal(PBKDF2_ITERATIONS, 600000);
  assert.equal(made.wrapped.kdf.iterations, 600000);
  assert.equal(made.wrapped.kdf.hash, 'SHA-256');
  assert.equal(made.key.extractable, false);
  assert.deepEqual([...made.key.usages].sort(), ['decrypt', 'encrypt']);
  await assert.rejects(globalThis.crypto.subtle.exportKey('raw', made.key));
  assert.deepEqual(Object.keys(made.wrapped).sort(), ['created', 'kdf', 'key', 'kind', 'version', 'wrap', 'wrappedKey']);
});

test('wrap and unwrap with the passphrase: the unwrapped key opens what the first key sealed', async () => {
  const cell = await encryptField(made.key, 'mood', 4);
  const again = await unwrapUserKey(JSON.parse(JSON.stringify(made.wrapped)), PASS);
  assert.equal(await decryptField(again, 'mood', cell), 4);
});

test('a wrong passphrase fails', async () => {
  await assert.rejects(unwrapUserKey(made.wrapped, 'wrong passphrase'), /wrong passphrase/);
});

test('confidential field encrypt and decrypt, with base64 and a fresh iv', async () => {
  for (const v of [0, 14, 7.5, true, false, 'most_days']) {
    const cell = await encryptField(made.key, 'alcohol_units', v);
    assert.ok(isEncrypted(cell));
    assert.match(cell, /^enc1:[A-Za-z0-9+/=]{16}:[A-Za-z0-9+/=]+$/);
    assert.equal(await decryptField(made.key, 'alcohol_units', cell), v);
  }
  const a = await encryptField(made.key, 'smoking', true), b = await encryptField(made.key, 'smoking', true);
  assert.notEqual(a, b);
});

test('a cell cannot be moved to another column, or opened with another key', async () => {
  const cell = await encryptField(made.key, 'alcohol_units', 10);
  await assert.rejects(decryptField(made.key, 'mood', cell));
  const other = await createUserKey('another test passphrase');
  await assert.rejects(decryptField(other.key, 'alcohol_units', cell));
});
