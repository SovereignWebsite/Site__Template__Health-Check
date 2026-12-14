import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recordBook, questions, series, latest, display, valid, bodyIds, bodyId, where } from '../site/designs/experiments/points.mjs';
import { readJSON } from './helpers.mjs';

const left={area:'left_knee',kind:'pain'}, right={...left,area:'right_knee'};
const fresh=()=>recordBook(new Date(2026,11,14,12));
const read=path=>readFileSync(new URL('../site/'+path,import.meta.url),'utf8');

test('the Lab carries the template fields and valid fictional types, including false and zero',()=>{
  const base=readJSON('site/api/latest/data/questions.json').questions;
  assert.deepEqual(questions.map(q=>q.id),base.map(q=>q.id));
  const book=fresh();
  for (const [i,q] of questions.entries()) {
    for (const field of Object.keys(q)) assert.deepEqual(q[field],base[i][field]);
    const p=latest(book.entries,{area:null,kind:q.id});
    assert.ok(valid(p,p.value),q.id);
  }
  assert.equal(display(book.entries.find(p=>p.kind==='smoking')),'No');
  assert.equal(display(series(book.entries,right).at(-2)),'0/10');
});

test('each side has its own chronology, even after correcting a backdated point or adding a zero',()=>{
  const b=fresh();
  const unknown={...left,area:'knees'};
  assert.equal(series(b.entries,unknown).length,1);
  assert.equal(series(b.entries,left).length,5);
  assert.equal(valid(unknown,5),false);
  const original=latest(b.entries,right);
  b.add(left,0,'2026-12-14');
  const old=b.add(left,10,'2026-11-02');
  b.add(left,8,'2026-11-03',old.id);
  assert.equal(series(b.entries,left)[0].value,8);
  assert.equal(latest(b.entries,left).value,0);
  assert.equal(latest(b.entries,right),original);
  assert.throws(()=>b.add(right,11,'2026-12-14'));
  assert.throws(()=>b.add(right,3,'2026-12-15'));
  assert.throws(()=>b.add(right,3,'2026-02-30'));
  assert.throws(()=>b.add(left,3,'2026-12-14',original.id));
});

test('one undo restores the exact selected entries and leaves others alone',()=>{
  const b=fresh();
  const before=b.entries;
  const ids=new Set([latest(before,left).id,latest(before,right).id]);
  b.remove(ids);
  assert.deepEqual(b.entries,before.filter(p=>!ids.has(p.id)));
  b.restore();
  assert.deepEqual(b.entries,before);
  assert.equal(b.canUndo,false);
});

test('specialist activity values do not alter pain',()=>{
  const b=fresh(), activity={...left,kind:'impact'};
  const pain=latest(b.entries,left);
  b.add(activity,4,'2026-12-14');
  assert.equal(latest(b.entries,left),pain);
  assert.equal(latest(b.entries,activity).value,4);
  assert.equal(valid({...activity,area:'left_arm'},5),false);
});

test('the experiments route keeps its offline policy, original routes and both entry points',()=>{
  const root='designs/experiments/';
  const page=read(root+'index.html');
  assert.match(page,/connect-src 'none'/);
  assert.match(read('admin/index.html'),/href="\.\.\/designs\/experiments\//);
  assert.match(read('designs/index.html'),/href="experiments\//);
  for (const path of ['lab/?gallery=1','lab/?pack=1','visit/?story=sample','visit/#changes','visit/#graph','visit/#check-in','visit/#overview','visit/#decisions','visit/?example=1']) {
    assert.ok(page.includes(path),path);
  }
  for (const file of ['points.mjs','experiments.mjs','portrait.mjs']) assert.doesNotMatch(read(root+file),
    /\b(?:fetch|localStorage|sessionStorage|indexedDB|sendBeacon|XMLHttpRequest|innerHTML|WebSocket|googleapis)\b/);
});

test('every point the Lab stores uses a body-map id, and a legacy pair id stays unsided history',()=>{
  const map=readJSON('site/api/latest/data/body-map.json');
  const ids=new Set(map.areas.map(a=>a.id));
  for (const id of bodyIds) assert.ok(ids.has(id),id);
  for (const p of fresh().entries.filter(p=>p.area)) assert.ok(ids.has(p.area)||Object.hasOwn(map.aliases,p.area),p.area);
  assert.equal(bodyId('knees','left'),'left_knee');
  assert.equal(bodyId('wrists_hands','right'),'right_wrist_hand');
  assert.equal(bodyId('knees',null),'knees');
  assert.deepEqual(where('left_ankle_foot'),{region:'ankles_feet',side:'left'});
  assert.deepEqual(where('knees'),{region:'knees',side:null});
  assert.deepEqual(where('lower_back'),{region:'lower_back',side:null});
  assert.equal(valid({area:'knees',kind:'pain'},3),false);
});
