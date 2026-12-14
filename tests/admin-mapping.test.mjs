// The Digital Me mapping admin (site/js/admin-mapping.mjs): default + override -> effective map, editing cells,
// checking an override from Drive or a file, scoring sample answers, and Drive with drive.appdata only. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON } from './helpers.mjs';
import {
  mergeMapping, validateMap, validateOverride, tidyOverride, setCell, removeCell, resetCell, cellState,
  areaScores, levelFor, concern, emptyOverride, groupedAreas, readLocal, writeLocal, createMappingDrive, driveAction,
  DRIVE_FILE, DRIVE_SCOPE, MAPPING_KEY, groupName, cellLabel, overrideWords,
} from '../site/js/admin-mapping.mjs';
import { profileAnswers } from '../site/js/sample-profiles.mjs';
import { readFileSync } from 'node:fs';

const defaults = validateMap(readJSON('site/api/latest/data/body-map.json'), questions);

test('the default body map maps every question, to known areas, with the three levels', () => {
  for (const q of questions) assert.ok(defaults.questions[q.id]?.length, q.id);
  const ids = new Set(defaults.areas.map((a) => a.id));
  for (const id of ['head', 'neck', 'upper_back', 'lower_back', 'chest', 'heart', 'lungs', 'stomach', 'liver', 'kidneys', 'brain', 'left_shoulder', 'right_shoulder', 'left_arm', 'right_arm', 'left_elbow', 'right_elbow', 'left_wrist_hand', 'right_wrist_hand', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle_foot', 'right_ankle_foot']) assert.ok(ids.has(id), id);
  assert.equal(ids.size, 25);
  assert.deepEqual(defaults.aliases.knees, ['left_knee', 'right_knee']);
  for (const id of ['heart', 'lungs', 'stomach', 'liver', 'kidneys', 'brain']) assert.equal(defaults.areas.find((a) => a.id === id).group, 'organ');
  assert.deepEqual(defaults.levels.map((l) => l.label), ['Fine', 'Watch', 'Problem']);
});

test('merge: no override gives the defaults, and neither input is changed', () => {
  const before = JSON.stringify(defaults);
  assert.deepEqual(mergeMapping(defaults, emptyOverride()), defaults);
  assert.deepEqual(mergeMapping(defaults), defaults);
  const o = { version: 1, questions: { smoking: [{ area: 'lungs', weight: 0.5, better: 'low' }] } };
  const oBefore = JSON.stringify(o);
  const m = mergeMapping(defaults, o);
  m.questions.smoking[0].weight = 0.1;
  m.areas[0].label = 'x';
  assert.equal(JSON.stringify(defaults), before);
  assert.equal(JSON.stringify(o), oBefore);
});

test('merge: a question entry replaces the default for that question only; [] unmaps it', () => {
  const o = { version: 1, questions: { smoking: [{ area: 'lungs', weight: 0.5, better: 'low' }], mood: [] } };
  const m = mergeMapping(defaults, o);
  assert.deepEqual(m.questions.smoking, [{ area: 'lungs', weight: 0.5, better: 'low' }]);
  assert.deepEqual(m.questions.mood, []);
  assert.deepEqual(m.questions.stress, defaults.questions.stress);
});

test('merge: areas replace by id (new ids are added); levels replace whole', () => {
  const levels = [{ max: 0.5, colour: '#000000', label: 'Low' }, { max: 1, colour: '#ffffff', label: 'High' }];
  const o = { version: 1, questions: {}, areas: [{ id: 'heart', label: 'Heart (cardio)', group: 'organ' }, { id: 'skin', label: 'Skin', group: 'organ' }], levels };
  const m = mergeMapping(defaults, o);
  assert.equal(m.areas.length, defaults.areas.length + 1);
  assert.equal(m.areas.find((a) => a.id === 'heart').label, 'Heart (cardio)');
  assert.equal(m.areas.indexOf(m.areas.find((a) => a.id === 'heart')), defaults.areas.findIndex((a) => a.id === 'heart'));
  assert.equal(m.areas.at(-1).id, 'skin');
  assert.deepEqual(m.levels, levels);
});

test('edit: set, add, remove and reset a cell; the override holds only real changes', () => {
  let o = setCell(emptyOverride(), defaults, 'smoking', 'lungs', { weight: 0.4, better: 'low' });
  assert.deepEqual(Object.keys(o.questions), ['smoking']);
  assert.equal(cellState(defaults, o, 'smoking', 'lungs').changed, true);
  assert.equal(cellState(defaults, o, 'smoking', 'heart').changed, false, 'the other cell of the question keeps its default');
  o = setCell(o, defaults, 'smoking', 'kidneys', { weight: 0.7, better: 'low' });
  assert.deepEqual(cellState(defaults, o, 'smoking', 'kidneys'), { def: null, eff: { area: 'kidneys', weight: 0.7, better: 'low' }, changed: true });
  o = removeCell(o, defaults, 'smoking', 'heart');
  assert.equal(cellState(defaults, o, 'smoking', 'heart').eff, null);
  assert.equal(cellState(defaults, o, 'smoking', 'heart').changed, true);
  for (const area of ['lungs', 'kidneys', 'heart']) o = resetCell(o, defaults, 'smoking', area);
  assert.deepEqual(o, emptyOverride(), 'all reset: nothing left to save');
  assert.deepEqual(setCell(emptyOverride(), defaults, 'smoking', 'lungs', { ...defaults.questions.smoking[0] }), emptyOverride(), 'setting the default is no change');
  assert.throws(() => setCell(emptyOverride(), defaults, 'smoking', 'lungs', { weight: 2, better: 'low' }), /0 to 1/);
  assert.throws(() => setCell(emptyOverride(), defaults, 'smoking', 'nowhere', { weight: 0.2, better: 'low' }), /unknown area/);
});

test('validate: an override from Drive or a file is checked before use', () => {
  const ok = { version: 1, questions: { stress: [{ area: 'head', weight: 1, better: 'low' }] } };
  assert.deepEqual(validateOverride(ok, defaults, questions), ok);
  const bad = [
    null, [], { questions: {} }, { version: 2, questions: {} }, { version: 1, extra: 1 },
    { version: 1, questions: { nope: [] } },
    { version: 1, questions: { stress: [{ area: 'head', weight: -0.1, better: 'low' }] } },
    { version: 1, questions: { stress: [{ area: 'head', weight: 0.1, better: 'up' }] } },
    { version: 1, questions: { stress: [{ area: 'head', weight: 0.1, better: 'low' }, { area: 'head', weight: 0.2, better: 'low' }] } },
    { version: 1, questions: { stress: [{ area: 'head', weight: 0.1, better: 'low', note: 'x' }] } },
    { version: 1, levels: [{ max: 0.5, colour: 'red', label: 'x' }, { max: 1, colour: '#000000', label: 'y' }] },
    { version: 1, levels: [{ max: 0.5, colour: '#000000', label: 'x' }] },
    { version: 1, areas: [{ id: 'Bad Id', label: 'x', group: 'y' }] },
  ];
  for (const b of bad) assert.throws(() => validateOverride(b, defaults, questions), Error, JSON.stringify(b));
  // A new area may be used by a question in the same override.
  const withArea = { version: 1, areas: [{ id: 'skin', label: 'Skin', group: 'organ' }], questions: { outdoor_minutes: [{ area: 'skin', weight: 0.5, better: 'low' }] } };
  assert.deepEqual(validateOverride(withArea, defaults, questions), withArea);
  assert.deepEqual(tidyOverride({ version: 1, questions: { mood: defaults.questions.mood } }, defaults), emptyOverride());
});

test('aliases (B5): the default map\'s old pair ids are accepted; an override may add aliases; a bad one is refused', () => {
  const raw = readJSON('site/api/latest/data/body-map.json');
  assert.deepEqual(validateMap(raw, questions).aliases, raw.aliases);
  assert.throws(() => validateMap({ ...raw, extra: 1 }, questions), /unknown field extra/);
  for (const aliases of [{ head: ['neck'] }, { kneecaps: ['nowhere'] }, { kneecaps: [] }, { kneecaps: 'left_knee' },
    { kneecaps: ['left_knee', 'left_knee'] }, { 'Bad Id': ['left_knee'] }, []]) {
    assert.throws(() => validateMap({ ...raw, aliases }, questions), /aliases/, JSON.stringify(aliases));
    assert.throws(() => validateOverride({ version: 1, aliases }, defaults, questions), /aliases/, JSON.stringify(aliases));
  }
  const ok = { version: 1, questions: {}, aliases: { kneecaps: ['left_knee', 'right_knee'] } };
  assert.deepEqual(validateOverride(ok, defaults, questions), ok);
  // An alias may name an area the same override adds.
  const withArea = { version: 1, questions: {}, areas: [{ id: 'skin', label: 'Skin', group: 'organ' }], aliases: { body_surface: ['skin'] } };
  assert.deepEqual(validateOverride(withArea, defaults, questions), withArea);
  assert.throws(() => validateOverride({ version: 1, aliases: {}, colours: {} }, defaults, questions), /unknown field: colours/);
  const merged = mergeMapping(defaults, ok);
  assert.deepEqual(merged.aliases.kneecaps, ['left_knee', 'right_knee']);
  assert.deepEqual(merged.aliases.knees, ['left_knee', 'right_knee'], 'the default aliases stay');
  assert.deepEqual(tidyOverride(ok, defaults), ok);
  assert.deepEqual(tidyOverride({ version: 1, questions: {}, aliases: { knees: ['left_knee', 'right_knee'] } }, defaults), emptyOverride());
  assert.equal(overrideWords(ok), 'Aliases changed.');
});

test('scores: the override changes the per-area scores the way it says', () => {
  const answers = profileAnswers(questions, 2); // poor habits, a smoker
  const before = areaScores(defaults, questions, answers);
  assert.ok(before.kidneys < 0.7, 'smoking does not feed the kidneys by default');
  assert.ok(before.lungs > 0.5);
  assert.equal(levelFor(defaults.levels, before.lungs).label, 'Problem');
  const o = setCell(emptyOverride(), defaults, 'smoking', 'kidneys', { weight: 1, better: 'low' });
  const after = areaScores(mergeMapping(defaults, o), questions, answers);
  assert.ok(after.kidneys > before.kidneys, 'a smoker\'s kidneys score rises once smoking feeds them');
  assert.equal(after.lungs, before.lungs);
  const good = areaScores(defaults, questions, profileAnswers(questions, 7));
  for (const [area, s] of Object.entries(good)) if (s !== null) assert.ok(s <= 0.2, `${area} ${s}`);
  assert.equal(levelFor(defaults.levels, null), null);
  const smoking = questions.find((q) => q.id === 'smoking');
  assert.equal(concern(smoking, true, 'low'), 1);
  assert.equal(concern(smoking, false, 'low'), 0);
  const steps = questions.find((q) => q.id === 'steps_estimate');
  assert.equal(concern(steps, 8000, 'high'), 0, 'inside the typical range is fine');
  assert.equal(concern(steps, 0, 'high'), 1);
  const meals = questions.find((q) => q.id === 'meal_pattern');
  assert.equal(concern(meals, 'regular', 'high'), 0);
  assert.equal(concern(meals, 'irregular', 'high'), 1);
});

test('columns: each group\'s areas together', () => {
  const groups = groupedAreas(defaults.areas);
  assert.deepEqual(groups.flatMap((g) => g.areas).length, defaults.areas.length);
  assert.equal(new Set(groups.map((g) => g.name)).size, groups.length);
});

test('this browser: one key, the override only; storage that throws is survived', () => {
  const items = new Map();
  const storage = { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
  assert.equal(readLocal(storage), null);
  const o = setCell(emptyOverride(), defaults, 'mood', 'brain', { weight: 0.2, better: 'high' });
  assert.equal(writeLocal(storage, o), true);
  assert.deepEqual([...items.keys()], [MAPPING_KEY]);
  assert.deepEqual(readLocal(storage), o);
  const broken = { getItem() { throw Error('SecurityError'); }, setItem() { throw Error('SecurityError'); } };
  assert.equal(readLocal(broken), null);
  assert.equal(writeLocal(broken, o), false);
  assert.equal(readLocal(null), null);
});

test('Drive: asks for drive.appdata only, and writes the override alone to digital-me-mapping.json in appDataFolder', async () => {
  assert.equal(DRIVE_FILE, 'digital-me-mapping.json');
  assert.equal(DRIVE_SCOPE, 'https://www.googleapis.com/auth/drive.appdata');
  const asked = [], calls = [];
  const gis = {
    initTokenClient(cfg) {
      return { requestAccessToken() { asked.push(cfg.scope); cfg.callback({ access_token: 'test-token', expires_in: 3600, scope: cfg.scope }); } };
    },
    revoke(_t, done) { done?.(); },
  };
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body });
    if (url.includes('/drive/v3/files?')) return Response.json({ files: [] });
    return Response.json({ id: 'f1', name: DRIVE_FILE });
  };
  const drive = createMappingDrive({ clientId: '374618197906-test.apps.googleusercontent.com', env: { gis, fetch } });
  await drive.connect();
  assert.deepEqual(asked, ['openid email profile https://www.googleapis.com/auth/drive.appdata']);
  const o = setCell(emptyOverride(), defaults, 'mood', 'brain', { weight: 0.2, better: 'high' });
  await drive.save(o);
  const write = calls.find((c) => c.method === 'POST');
  assert.match(write.url, /^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?uploadType=multipart/);
  assert.match(write.body, /"name":"digital-me-mapping\.json","parents":\["appDataFolder"\]/);
  assert.ok(write.body.includes(JSON.stringify(o)), 'the override, and nothing else');
  assert.ok(!write.body.includes('"levels"') && !write.body.includes('"areas"'), 'not the default map');
  for (const c of calls) assert.match(c.url, /^https:\/\/www\.googleapis\.com\//);
});

test('R8-06 and R8-07: group headings read as words, and each matrix cell has a plain screen reader name', () => {
  assert.equal(groupName('upper_body'), 'Upper body');
  assert.equal(groupName('lower_body'), 'Lower body');
  assert.equal(groupName('organ'), 'Organs');
  assert.equal(groupName('new_group'), 'New group');
  assert.equal(cellLabel('sleep_hours', 'Brain', { area: 'brain', weight: 0.6, better: 'high' }), 'Sleep hours to Brain, weight 0.6, higher is better');
  assert.equal(cellLabel('sitting_hours', 'Neck', { area: 'neck', weight: 0.6, better: 'low' }), 'Sitting hours to Neck, weight 0.6, lower is better');
  assert.equal(cellLabel('sleep_hours', 'Neck', null), 'Sleep hours to Neck, no link');
  // The grid is one Tab stop: cells are table cells with a roving tabindex, never a button each.
  const page = readFileSync(new URL('../site/js/admin-mapping.mjs', import.meta.url), 'utf8');
  assert.match(page, /tabindex: r === active\.r && c === active\.c \? '0' : '-1'/);
  assert.doesNotMatch(page, /el\('button'/);
  const html = readFileSync(new URL('../site/admin/digital-me/index.html', import.meta.url), 'utf8');
  assert.match(html, /<table id="matrix" class="matrix" role="grid"/);
  assert.match(html, /<header class="mast">/);
  assert.doesNotMatch(html, /family-credit|<header class="top">|policy\.css/);
});

test('R9-08: the override count is singular or plural, and Apply is announced beside the editor', () => {
  assert.equal(overrideWords(emptyOverride()), 'No override: the default map is in use.');
  const one = { version: 1, questions: { wake_rested: [] } };
  assert.equal(overrideWords(one), '1 question overridden.');
  assert.equal(overrideWords({ version: 1, questions: { a: [], b: [] }, levels: [] }), '2 questions overridden, levels changed.');
  assert.equal(overrideWords({ version: 1, questions: {}, areas: [] }), 'Areas changed.');
  const html = readFileSync(new URL('../site/admin/digital-me/index.html', import.meta.url), 'utf8');
  const editor = html.slice(html.indexOf('<form id="editor"'), html.indexOf('</form>', html.indexOf('<form id="editor"')));
  assert.match(editor, /<p id="ed-said" role="status" aria-live="polite"><\/p>/);
  const page = readFileSync(new URL('../site/js/admin-mapping.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /question\(s\)/);
  assert.match(page, /'Cell updated\.'\); applied\('Applied\.'\);/);
});

// Safari opens Google's window only from the tap itself (v0.1.67): Save and Load ask for the token synchronously in
// the click, and a blocked window or a cancel each get their own message.
test('Drive: Save and Load ask for the token synchronously in the click; blocked and cancelled say so', async () => {
  let inClick = false, answer = 'grant';
  const requests = [], said = [];
  const gis = {
    initTokenClient(cfg) {
      return { requestAccessToken() {
        requests.push(inClick);
        if (!inClick || answer === 'blocked') return cfg.error_callback({ type: 'popup_failed_to_open' });
        if (answer === 'closed') return cfg.error_callback({ type: 'popup_closed' });
        cfg.callback({ access_token: 'test-token', expires_in: 3600, scope: cfg.scope });
      } };
    },
    revoke(_t, done) { done?.(); },
  };
  const fetch = async (url) => (url.includes('/drive/v3/files?') ? Response.json({ files: [] }) : Response.json({ id: 'f1', name: DRIVE_FILE }));
  const tap = (drive, fn) => { inClick = true; try { return driveAction(drive, fn, (m) => said.push(m)); } finally { inClick = false; } };
  const make = () => createMappingDrive({ clientId: '374618197906-test.apps.googleusercontent.com', env: { gis, fetch } });

  answer = 'blocked';
  const blocked = make();
  assert.equal(await tap(blocked, async () => assert.fail('not reached')), false);
  assert.match(said.at(-1), /^Google's window was blocked\. Tap the same button again to open it\./);
  answer = 'closed';
  assert.equal(await tap(blocked, async () => assert.fail('not reached')), false);
  assert.match(said.at(-1), /^Google sign-in was cancelled\./);
  answer = 'grant';
  let saved = false;
  assert.equal(await tap(blocked, async (d) => { await d.save(emptyOverride()); saved = true; }), true);
  assert.ok(saved);
  assert.equal(await tap(blocked, async (d) => d.load()), true);
  assert.deepEqual(requests, [true, true, true], 'every request in the click; the held token serves Load');
  const page = readFileSync(new URL('../site/js/admin-mapping.mjs', import.meta.url), 'utf8');
  assert.match(page, /if \(live\) loadGis\(\)/, 'GIS loads at page load on the live site');
  assert.doesNotMatch(page, /await loadGis\(\);\s*\n\s*drive \?\?=/, 'no wait for GIS between the click and the request');
});
