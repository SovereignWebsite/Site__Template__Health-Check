import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPayload, fitPayload, encodePayload, decodePayload, doctorLink, fromHash, validatePayload, doctorUrl, MAX_CHECKS, MAX_CHARS } from '../site/api/latest/doctor-link.mjs';
import { areaChanges, answerChanges, checkLabels, DOCTOR_HINT } from '../site/js/doctor-page.mjs';
import { reportText } from '../site/js/visit-model.mjs';
import { describePayload as describeLink } from '../site/api/latest/doctor-link.mjs';
import { shareSnapshot } from '../site/api/latest/report-file.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { questions } from './helpers.mjs';

const map = JSON.parse(readFileSync(new URL('../site/api/latest/data/body-map.json', import.meta.url), 'utf8'));
const users = syntheticUsers(questions, 3, 7);
const rows = users.map((u, i) => ({ ...u.response, id: 'c' + i, savedAt: `2026-1${i}-0${i + 1}T10:00:00Z` }));
const selected = new Set(['sleep_hours', 'sleep_quality', 'wake_rested']);
const pains = { c2: [{ area: 'right_knee', level: 7, kind: 'pain' }, { area: 'lower_back', level: 3, kind: 'stiff' }] };

test('doctor link: payload round trip, oldest first, only the selected questions, pains of each check', () => {
  const data = buildPayload(questions, rows, rows[2], selected, pains);
  assert.equal(data.c.length, 3);
  assert.deepEqual(data.c.map(c => c.t), ['2026-10-01', '2026-11-02', '2026-12-03']);
  for (const c of data.c) assert.ok(Object.keys(c.a).every(id => selected.has(id)));
  assert.equal(data.c[0].p, undefined);
  assert.deepEqual(data.c[2].p, [['right_knee', 7, 'pain'], ['lower_back', 3, 'stiff']]);
  const link = doctorLink(data);
  assert.ok(link.startsWith(doctorUrl() + '#d='));
  const back = decodePayload(fromHash(link.slice(link.indexOf('#'))), questions, map);
  assert.deepEqual(back, { v: 1, c: data.c.map(c => ({ ...c, p: c.p ?? [] })) });
  // An earlier check only: no later checks are included.
  assert.equal(buildPayload(questions, rows, rows[0], selected).c.length, 1);
});

test('doctor link: validation rejects bad payloads', () => {
  const good = buildPayload(questions, rows, rows[2], selected, pains);
  const bad = [
    { ...good, v: 2 }, { v: 1, c: [] }, { v: 1, c: Array(MAX_CHECKS + 1).fill(good.c[0]) }, { ...good, extra: 1 },
    { v: 1, c: [{ ...good.c[0], a: { not_a_question: 1 } }] },
    { v: 1, c: [{ ...good.c[0], a: { sleep_hours: 99 } }] },
    { v: 1, c: [{ ...good.c[0], a: { sleep_quality: '3' } }] },
    { v: 1, c: [{ ...good.c[0], t: '2026-02-30' }] },
    { v: 1, c: [{ ...good.c[0], p: [['spleen', 3, 'pain']] }] },
    { v: 1, c: [{ ...good.c[0], p: [['knees', 11, 'pain']] }] },
    { v: 1, c: [{ ...good.c[0], p: [['knees', 3, 'burn']] }] },
    { v: 1, c: [{ ...good.c[0], p: [['right_knee', 11, 'pain']] }] },
    { v: 1, c: [{ ...good.c[0], p: [['middle_knee', 3, 'pain']] }] },
    { v: 1, c: [{ ...good.c[0], name: 'Someone' }] },
  ];
  for (const b of bad) assert.throws(() => validatePayload(b, questions, map), /Not a valid doctor link/, JSON.stringify(b).slice(0, 80));
  assert.throws(() => decodePayload('!!!', questions, map), /unreadable/);
  assert.throws(() => decodePayload('e30', questions, map), /Not a valid/);
  assert.throws(() => decodePayload('a'.repeat(MAX_CHARS + 1), questions, map), /too long/);
  assert.equal(fromHash('#x=1'), null);
});

test('doctor link: the report ends with the link and still passes shareSnapshot checks', async () => {
  const all = new Set(questions.map(q => q.id));
  const link = doctorLink(buildPayload(questions, rows, rows[2], all, pains));
  const text = reportText(questions, rows[2], all, link);
  assert.equal(text.split('\n').at(-1), 'Open in Digital Me: ' + link);
  assert.ok(text.startsWith(reportText(questions, rows[2], all)));
  assert.doesNotMatch(encodePayload(buildPayload(questions, rows, rows[2], all, pains)), /[A-Z0-9]{32}/i);
  let sent = '';
  const session = { fetch: async (url, init) => {
    if (url.includes('/upload/')) { sent = init.body; return { ok: true, json: async () => ({ id: 'f1', webViewLink: 'https://drive.google.com/file/d/f1/view' }) }; }
    return { ok: true, json: async () => ({ id: 'p1', type: 'user', role: 'reader' }) };
  } };
  const out = await shareSnapshot(session, { recipient: 'doctor@example.com', text });
  assert.equal(out.permissionId, 'p1');
  assert.ok(sent.includes('Open in Digital Me: ' + link));
});

test('doctor view: per-area change between two checks', () => {
  const prev = { a: { sleep_hours: 8 }, p: [] }, cur = { a: { sleep_hours: 8 }, p: [['right_knee', 8, 'pain']] };
  const changes = areaChanges(prev, cur, questions, map);
  assert.ok(changes.includes('Right knee: from no answer to problem'));
  assert.ok(!changes.some(t => t.startsWith('Left knee')), 'the right knee only');
  assert.deepEqual(areaChanges(prev, prev, questions, map), []);
  // An older link's "knees" entry stands for both knees.
  const old = areaChanges(prev, { ...cur, p: [['knees', 8, 'pain']] }, questions, map);
  assert.ok(old.includes('Left knee: from no answer to problem') && old.includes('Right knee: from no answer to problem'));
});

test('doctor link: the two review ticks leave out earlier checks or where it hurts, and the words match the payload', async () => {
  const { describePayload } = await import('../site/api/latest/doctor-link.mjs');
  const labels = Object.fromEntries(map.areas.map(a => [a.id, a.label]));
  const full = buildPayload(questions, rows, rows[2], selected, pains);
  assert.equal(describePayload(full, labels), 'The "Open in Digital Me" link carries your 3 ticked answers from this check (3 Dec 2026), ' +
    'the same questions from your 2 earlier checks (dates: 1 Oct 2026, 2 Nov 2026) and where it hurts: Right knee pain 7, Lower back stiffness 3. Nothing else.');
  const noEarlier = buildPayload(questions, rows, rows[2], selected, pains, { earlier: false });
  assert.equal(noEarlier.c.length, 1);
  assert.deepEqual(noEarlier.c[0].p, full.c.at(-1).p);
  assert.match(describePayload(noEarlier, labels), /no earlier checks and where it hurts: Right knee pain 7/);
  const noPains = buildPayload(questions, rows, rows[2], selected, pains, { pains: false });
  assert.equal(noPains.c.length, 3);
  assert.ok(noPains.c.every(c => c.p === undefined));
  assert.match(describePayload(noPains, labels), /2 earlier checks .* and nothing about where it hurts\. Nothing else\.$/);
  // The words describe what the decoded link holds, nothing more.
  const link = doctorLink(noPains);
  const back = decodePayload(fromHash(link.slice(link.indexOf('#'))), questions, map);
  assert.equal(describePayload(back, labels), describePayload(noPains, labels));
  const none = buildPayload(questions, rows, rows[2], selected, pains, { earlier: false, pains: false });
  assert.deepEqual(Object.keys(none.c[0]).sort(), ['a', 't']);
});

test('doctor link: its area labels match body-map.json', async () => {
  const { AREA_LABELS } = await import('../site/api/latest/doctor-link.mjs');
  assert.deepEqual(AREA_LABELS, Object.fromEntries(map.areas.map(a => [a.id, a.label])));
});

test('Left and right (B5): a link made before the split, with the old "knees" code, still decodes and says "Knees (both)"', async () => {
  const { describePayload, AREA_MAP } = await import('../site/api/latest/doctor-link.mjs');
  assert.deepEqual(AREA_MAP.aliases, map.aliases, 'the visit\'s copy of the old codes matches body-map.json');
  // Encoded as an older build wrote it: the payload format is unchanged, only the area code is the old one.
  const before = { v: 1, c: [{ t: '2026-12-12', a: { sleep_hours: 6 }, p: [['knees', 7, 'pain'], ['hips', 2, 'stiff']] }] };
  const link = doctorLink(before);
  for (const m of [map, AREA_MAP]) assert.deepEqual(decodePayload(fromHash(link.slice(link.indexOf('#'))), questions, m), before);
  assert.match(describePayload(before), /where it hurts: Knees \(both\) pain 7, Hips \(both\) stiffness 2\. Nothing else\.$/);
  // The 14 side codes decode too, each with its own words.
  const sides = { v: 1, c: [{ t: '2026-12-14', a: {}, p: [['right_knee', 7, 'pain'], ['left_wrist_hand', 3, 'weak']] }] };
  const back = decodePayload(fromHash(doctorLink(sides).slice(doctorLink(sides).indexOf('#'))), questions, AREA_MAP);
  assert.deepEqual(back, sides);
  assert.match(describePayload(back), /Right knee pain 7, Left wrist and hand weakness 3/);
});

test('R9-07: one earlier check reads "date", more read "dates"', async () => {
  const { describePayload } = await import('../site/api/latest/doctor-link.mjs');
  const one = { v: 1, c: [{ t: '2026-12-13', a: { sleep_hours: 5 }, p: [] }, { t: '2026-12-13', a: { sleep_hours: 6 }, p: [] }] };
  assert.match(describePayload(one), /from your 1 earlier check \(date: 13 Dec 2026\)/);
  const two = { v: 1, c: [one.c[0], one.c[0], one.c[1]] };
  assert.match(describePayload(two), /from your 2 earlier checks \(dates: 13 Dec 2026, 13 Dec 2026\)/);
});

test('R9-03: checks on the same day get distinct labels; a date seen once stays plain', () => {
  const checks = [{ t: '2026-12-01' }, { t: '2026-12-13' }, { t: '2026-12-13' }, { t: '2026-12-14' }];
  assert.deepEqual(checkLabels(checks), ['1 Dec 2026', '13 Dec 2026 (1)', '13 Dec 2026 (2)', '14 Dec 2026']);
  assert.equal(new Set(checkLabels(checks)).size, checks.length);
  // The link itself is unchanged: dates only, so the report written to Drive is too.
  assert.throws(() => validatePayload({ v: 1, c: [{ t: '2026-12-13T10:37', a: {} }] }, questions, map), /date/);
});

test('R9-05: changed answers in words, only those shared in both checks', () => {
  const prev = { a: { sleep_hours: 5, wake_rested: false, stress: 2 }, p: [] };
  const cur = { a: { sleep_hours: 6, wake_rested: false, mood: 3 }, p: [] };
  assert.deepEqual(answerChanges(prev, cur, questions), ['On a usual night, how many hours do you sleep? from 5 hours to 6 hours']);
  assert.deepEqual(answerChanges(prev, prev, questions), []);
  // A rating reads "out of 5" on screen.
  assert.deepEqual(answerChanges({ a: { stress: 2 } }, { a: { stress: 4 } }, questions), [questions.find(q => q.id === 'stress').text + ' from 2 out of 5 to 4 out of 5']);
});

test('R9-04: the doctor view speaks to the doctor, without the patient banner (the 10p meter stays, as on every page)', () => {
  assert.equal(DOCTOR_HINT, 'An illustration of the patient’s answers, not a diagnosis. Every answer changes at least one area.');
  const html = readFileSync(new URL('../site/doctor/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /your own Google account/);
  const main = html.slice(html.indexOf('<main'));
  assert.doesNotMatch(main.replace(/<[^>]+>/g, ' '), /\b[Yy]our?\b/, 'no "you" or "your" in the doctor page');
  const page = readFileSync(new URL('../site/js/doctor-page.mjs', import.meta.url), 'utf8');
  assert.match(page, /bodyPanel\(document, \{ questions: qs, map, hint: DOCTOR_HINT \}\)/);
});

// Dinis, 14 Dec 2026: "yes select all should include the saved checks since it is important for the doctor to have the
// history". Every earlier check goes with the link by default, each with its own ratings for where it hurts, up to
// what one link holds; then the most recent that fit, and fitPayload says how many.
const history = n => Array.from({ length: n }, (_, i) => {
  const d = new Date(Date.UTC(2025, 0, 1) + i * 7 * 864e5).toISOString();
  return { ...syntheticUsers(questions, 1, 100 + i)[0].response, id: 'h' + i, savedAt: d };
});
test('history: every earlier check and its ratings go with the link by default', () => {
  const rows = history(12), all = new Set(questions.map(q => q.id));
  const painsById = Object.fromEntries(rows.map((r, i) => [r.id, [{ area: 'right_knee', level: i % 11, kind: 'pain' }]]));
  const fit = fitPayload(questions, rows, rows.at(-1), all, painsById);
  assert.deepEqual([fit.included, fit.available, fit.limited], [11, 11, false]);
  assert.equal(fit.data.c.length, 12, 'more than the five checks v0.5 allowed');
  assert.ok(fit.data.c.every((c, i) => c.p[0][1] === i % 11), 'each check keeps its own rating');
  const back = decodePayload(fromHash(doctorLink(fit.data).replace(/^[^#]*/, '')), questions, map);
  assert.equal(back.c.length, 12);
    assert.match(describeLink(fit.data), /the same questions from your 11 earlier checks .* and your ratings for where it hurts in 11 earlier checks\. Nothing else\.$/);
  // Leaving out the history or the ratings.
  assert.equal(fitPayload(questions, rows, rows.at(-1), all, painsById, { earlier: false }).data.c.length, 1);
  assert.ok(fitPayload(questions, rows, rows.at(-1), all, painsById, { pains: false }).data.c.every(c => !c.p));
});
test('history: a long history fits the link by leaving out the oldest checks, and says how many go', () => {
  const rows = history(120), all = new Set(questions.map(q => q.id));
  const painsById = Object.fromEntries(rows.map(r => [r.id, [{ area: 'lower_back', level: 4, kind: 'stiff' }, { area: 'left_knee', level: 2, kind: 'pain' }]]));
  const fit = fitPayload(questions, rows, rows.at(-1), all, painsById);
  assert.equal(fit.available, 119);
  assert.equal(fit.limited, true);
  assert.ok(fit.included > 20 && fit.included < MAX_CHECKS, 'all 18 answers and two ratings: ' + fit.included + ' earlier checks fit');
  assert.ok(encodePayload(fit.data).length <= MAX_CHARS);
  // The most recent ones, oldest first, ending with the shared check.
  assert.equal(fit.data.c.at(-1).t, rows.at(-1).savedAt.slice(0, 10));
  assert.equal(fit.data.c[0].t, rows.at(-2 - fit.included + 1).savedAt.slice(0, 10));
  assert.ok(decodePayload(fromHash(doctorLink(fit.data).replace(/^[^#]*/, '')), questions, map));
  // One answer per check: the check limit applies before the length limit.
  const one = fitPayload(questions, rows, rows.at(-1), new Set(['sleep_hours']), {});
  assert.deepEqual([one.included, one.limited, one.data.c.length], [MAX_CHECKS - 1, true, MAX_CHECKS]);
});
