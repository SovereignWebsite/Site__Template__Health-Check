// data/storage.json (v0.5): the published list of what the API writes in live mode. Every name storeFiles(prefix)
// returns must be listed, so a new app data file cannot be added without being listed here too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { storeFiles, sheetFile } from '../site/api/latest/store.mjs';
import { ENTRY_SHEET } from '../site/api/latest/entry-log.mjs';
import { DEVICE_KEYS_DATABASE } from '../site/api/latest/device-key.mjs';
import { TAB_KEYS_DATABASE, DEVICE_SIGN_IN_PREFIX, SIGNED_IN_FLAG } from '../site/api/latest/device.mjs';

const doc = JSON.parse(readFileSync(new URL('../site/api/latest/data/storage.json', import.meta.url), 'utf8'));
const fill = (name, prefix) => name.replaceAll('<prefix>', prefix);

test('storage.json lists every name storeFiles(prefix) returns, under its key, for any prefix', () => {
  assert.equal(doc.kind, 'health-check/storage/v1');
  for (const prefix of ['health-check', 'mykneescore', 'a1-b2']) {
    const files = storeFiles(prefix);
    for (const [key, name] of Object.entries(files)) {
      const listed = doc.files.filter(f => f.storeFiles === key);
      assert.equal(listed.length, 1, `${key} listed once`);
      assert.equal(fill(listed[0].name, prefix), name, key);
      assert.equal(listed[0].where, 'app data');
      assert.equal(listed[0].kind, 'app data file');
    }
    for (const f of doc.files.filter(x => x.storeFiles)) assert.ok(Object.hasOwn(files, f.storeFiles), `${f.storeFiles} is a storeFiles key`);
    assert.ok(doc.files.some(f => fill(f.name, prefix) === sheetFile(ENTRY_SHEET, prefix)), 'the change log pointer');
  }
});

test('storage.json: every entry says where, what kind, clear or sealed, about answers, when and what turns it on', () => {
  const kinds = { 'app data': ['app data file'], 'My Drive': ['spreadsheet', 'drive file'], 'this browser': ['browser database', 'browser storage'] };
  for (const f of doc.files) {
    assert.ok(Object.hasOwn(kinds, f.where) && kinds[f.where].includes(f.kind), `${f.name}: ${f.where} / ${f.kind}`);
    assert.ok(['clear', 'sealed', 'clear and sealed'].includes(f.contents), f.name);
    assert.ok(['never', 'encrypted', 'clear'].includes(f.answers), f.name);
    assert.ok(['first save', 'first connection', "on a person's action"].includes(f.created), f.name);
    for (const k of ['holds', 'turnedOnBy']) assert.ok(typeof f[k] === 'string' && f[k].length > 10, `${f.name}: ${k}`);
  }
  const grants = doc.files.find(f => f.storeFiles === 'grants');
  assert.match(grants.turnedOnBy, /config\.agentAccess true \(default false\)/);
  // In this browser: the device key database, G17's kept sign-in and its sealing key, and the sign-in flag.
  const names = doc.files.filter(f => f.where === 'this browser').map(f => f.name).join('\n');
  for (const n of [DEVICE_KEYS_DATABASE, TAB_KEYS_DATABASE, DEVICE_SIGN_IN_PREFIX, SIGNED_IN_FLAG]) assert.ok(names.includes(n), n);
});

test('the API page and the guide link the list', () => {
  assert.match(readFileSync(new URL('../site/api/index.html', import.meta.url), 'utf8'), /href="latest\/data\/storage\.json"/);
  const guide = readFileSync(new URL('../docs/api-guide.md', import.meta.url), 'utf8');
  assert.match(guide, /^## What the API writes in your Drive$/m);
  for (const f of doc.files.filter(x => x.storeFiles)) assert.ok(guide.includes('`' + f.name + '`'), `the guide names ${f.name}`);
});
