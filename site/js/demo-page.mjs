// The demo walkthrough: five synthetic people, their responses saved to the demo twin, the twin sheet and app data
// shown as stored, and a confidential column decrypted to prove the round trip.
import { loadQuestions } from './api.mjs';
import { loadStore } from './api.mjs';
import { createUserKey, unwrapUserKey, decryptField, isEncrypted } from './api.mjs';
import { syntheticUsers } from './api.mjs';
const { DemoStore, KEY_FILE } = await loadStore(); // the Google tier (store.mjs and G17), on demand from api.mjs

const $ = (id) => document.getElementById(id);
const PASSPHRASE = 'test passphrase for the demo (synthetic)';
const ROUND_TRIP = 'alcohol_units';
const td = (text, cls) => { const c = document.createElement('td'); c.textContent = text; if (cls) c.className = cls; return c; };
const th = (text) => { const c = document.createElement('th'); c.textContent = text; c.scope = 'col'; return c; };
const short = (cell) => (isEncrypted(cell) ? `${String(cell).slice(0, 16)}...` : String(cell));

async function run(questions, seed) {
  const status = $('demo-status');
  const button = $('rerun');
  button.disabled = true;
  status.textContent = `Running with seed ${seed}...`;
  try {
    // 1. Five synthetic people.
    const users = syntheticUsers(questions, 5, seed);
    $('people').replaceChildren(...users.map(({ person }) => { const li = document.createElement('li'); li.textContent = `${person.label}, id ${person.id}`; return li; }));

    // 2. Sign in to the twin and make the key: only the wrapped key is saved to the twin app data folder.
    const store = new DemoStore({ questions });
    await store.signIn();
    await store.grantDrive();
    const made = await createUserKey(PASSPHRASE, store.keyOwner);
    await store.saveKey(made.wrapped);
    store.useKey(made.key);
    $('appdata').textContent = `${KEY_FILE}\n${JSON.stringify(JSON.parse(store.snapshot().appData[KEY_FILE]), null, 2)}`;

    // 3. Save each response and show the twin sheet exactly as stored.
    for (const u of users) await store.saveResponse(u.response);
    const snap = store.snapshot();
    $('sheet-head').replaceChildren(...snap.header.map(th));
    $('sheet-body').replaceChildren(...snap.rows.map((row) => {
      const tr = document.createElement('tr');
      row.forEach((cell) => tr.append(td(short(cell), isEncrypted(cell) ? 'cipher' : '')));
      return tr;
    }));
    const confidential = questions.filter((q) => q.confidential).map((q) => q.id);
    $('sheet-note').textContent = `${snap.rows.length} rows under a header row. Confidential columns (${confidential.join(', ')}) hold ciphertext; the rest are clear.`;

    // 4. Round trip: open the wrapped key from app data with the passphrase, decrypt one confidential column.
    const key = await unwrapUserKey(JSON.parse(snap.appData[KEY_FILE]), PASSPHRASE, store.keyOwner);
    const col = snap.header.indexOf(ROUND_TRIP);
    const rows = [];
    let ok = 0;
    for (let i = 0; i < snap.rows.length; i++) {
      const cell = snap.rows[i][col];
      const clear = await decryptField(key, { sheet: store.sheetId, responseId: users[i].response.id, fieldId: ROUND_TRIP }, cell);
      const same = clear === users[i].response.answers[ROUND_TRIP];
      if (same) ok++;
      const tr = document.createElement('tr');
      tr.append(td(users[i].person.label), td(short(cell), 'cipher'), td(String(clear)), td(same ? 'Yes' : 'No'));
      rows.push(tr);
    }
    $('trip-body').replaceChildren(...rows);
    let wrong;
    try { await unwrapUserKey(JSON.parse(snap.appData[KEY_FILE]), 'not the passphrase', store.keyOwner); wrong = 'A wrong passphrase opened the key: this should not happen.'; }
    catch (err) { wrong = `A wrong passphrase is refused, as it should be ("${err.message}").`; }
    $('trip-note').textContent = `${ok} of ${snap.rows.length} decrypted values match what was saved. ${wrong}`;
    status.textContent = `Done with seed ${seed}: 5 synthetic responses saved to the twin.`;
  } catch (err) {
    status.textContent = `The demo stopped: ${err.message}`;
  } finally {
    button.disabled = false;
  }
}

async function main() {
  const questions = await loadQuestions();
  let seed = 2026;
  $('rerun').addEventListener('click', () => run(questions, ++seed));
  await run(questions, seed);
}

main().catch((err) => { $('demo-status').textContent = `Could not start: ${err.message}`; });
