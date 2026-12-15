import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visitTrends } from '../site/js/visit-trends.mjs';
import { questions, readJSON } from './helpers.mjs';

class Node {
  constructor(tag,attrs={},children=[]) { this.tag=tag; this.attrs=attrs; this.children=children; }
  setAttribute(name,value) { this.attrs[name]=value; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children=children; }
  set textContent(s) { this.children=[s]; }
  get textContent() { return this.children.map(c => c.textContent ?? c).join(''); }
  all() { return [this, ...this.children.flatMap(c => c instanceof Node ? c.all() : [])]; }
  find(tag) { return this.all().filter(c => c.tag===tag); }
  byClass(cls) { return this.all().find(c => c.attrs.class===cls); }
  choose(i) { this.find('select')[0].attrs.onchange({target:{value:String(i)}}); }
}
const doc = { createElementNS:(_,tag) => new Node(tag) };
const h = (tag,attrs,...children) => new Node(tag,attrs,children.flat(Infinity).filter(c => c != null && c !== false));
const row = (id,answers={}) => ({id, savedAt:new Date(Date.UTC(2026,11,id,12)).toISOString(),answers});
const pain = (level,area='knees',kind='pain') => ({area,kind,level});
const { areas } = readJSON('site/api/latest/data/body-map.json');

test('B18: one series per area on the 0 to 10 scale, each reading with its band, including zero and gaps', () => {
  const rows=[row(3),row(1),row(2),row(4)];
  // Check 2 is older: it rated the knee's stiffness and its pain separately; the highest level is the one read (foldPains).
  const pains={ 1:[pain(6,'right_knee')], 2:[pain(5,'right_knee','stiff'),pain(2,'right_knee')], 3:[pain(0,'right_knee'),pain(3,'lower_back')], 5:[pain(9,'neck')] };
  const calls=[];
  const view=visitTrends(doc,h,rows,pains,(...args) => calls.push(args),{ areas });
  const plot=view.byClass('vt-plot'), result=view.byClass('vt-result');
  assert.equal(plot.attrs['aria-label'],'Right knee · rating by check');
  assert.deepEqual(plot.find('b').map(n=>n.textContent),['6','5','0','N/A']);
  assert.equal(plot.find('rect').length,3);
  assert.match(result.textContent,/0\/10, weakness.*-5 points.*5\/10, stiffness/);
  plot.find('button')[3].attrs.onclick();
  assert.match(result.textContent,/No reading/);
  plot.find('button')[0].attrs.onclick();
  assert.match(result.textContent,/6\/10, stiffness.*First reading/);
  assert.deepEqual(view.find('option').map(o=>o.textContent),['Right knee · rating','Lower back · rating']);
  view.choose(1);
  view.byClass('vt-action').find('button')[0].attrs.onclick();
  view.choose(0);
  view.byClass('vt-action').find('button')[0].attrs.onclick();
  assert.deepEqual(calls,[['lower_back'],['right_knee']]);
});

test('Recorded sides and older unsided entries never infer each other', () => {
  const view=visitTrends(doc,h,[row(1),row(2)],{
    1:[pain(5)], 2:[pain(8,'left_knee'),pain(4,'right_knee')],
  },()=>{}, {areas:[{id:'left_knee',label:'Left knee'},{id:'right_knee',label:'Right knee'}]});
  assert.deepEqual(view.find('option').map(o=>o.textContent),['Left knee · rating','Right knee · rating','Knees · rating']);
  assert.match(view.byClass('vt-result').textContent,/8\/10.*First reading/);
  view.choose(2);
  assert.match(view.byClass('vt-result').textContent,/5\/10.*First reading/);
  assert.equal(view.byClass('vt-action').find('button').length,0);
});

test('Other numeric answers respect scale, encrypted values, locked flags and existing dashboard', () => {
  const rows=[row(1,{sleep_hours:7,sleep_quality:4,water_glasses:0}), row(2,{sleep_quality:2,water_glasses:'enc2:secret'}),
    {...row(3,{sleep_quality:3,water_glasses:4}),locked:['water_glasses']}];
  const panel=visitTrends(doc,h,rows,{},null,{questions});
  assert.deepEqual(panel.find('option').map(n=>n.textContent),['Sleep quality','Water']);
  assert.match(panel.byClass('vt-result').textContent,/3\/5.*\+1 point.*2\/5/);
  panel.choose(1);
  assert.match(panel.byClass('vt-result').textContent,/0 glasses a day/);
  assert.equal(panel.find('rect').length,1);
  assert.doesNotMatch(panel.textContent,/secret|NaN|undefined/);
  assert.equal(visitTrends(doc,h,[row(1,{sleep_hours:8,stress:'enc2:x'})],{},null,{questions}),null);
});

test('Long histories page without hiding the latest recorded rating behind newer gaps', () => {
  const rows=Array.from({length:12},(_,i)=>row(i+1));
  const panel=visitTrends(doc,h,rows,{2:[pain(2)],6:[pain(4)]});
  const pages=panel.byClass('vt-pages');
  assert.match(pages.textContent,/3–7 of 12/);
  const [earlier,later]=pages.find('button');
  earlier.attrs.onclick();
  assert.equal(earlier.disabled,true);
  assert.match(pages.textContent,/1–2 of 12/);
  later.attrs.onclick();
  later.attrs.onclick();
  assert.equal(later.disabled,true);
  assert.match(pages.textContent,/8–12 of 12/);
  assert.equal(panel.find('rect').length,0);
});

test('Timeline points: an entry is a column only in its own chart, labelled Entry; a folded rating is one column', async () => {
  const { timeline } = await import('../site/api/latest/entry-log.mjs');
  const checks=[{...row(1,{sleep_quality:3}),id:'c1'},{...row(5,{sleep_quality:4}),id:'c5'}];
  const e=(id,day,fields) => ({id,savedAt:new Date(Date.UTC(2026,11,day,9)).toISOString(),symptom:null,previous:null,checkId:null,...fields});
  const entries=[
    e('a',3,{kind:'answer',target:'sleep_quality',value:2,source:'edit'}),
    e('b',2,{kind:'pain',target:'right_knee',symptom:'pain',value:6,source:'digital-me'}),
    // Tapped on the morning of the second check, in this session, then saved in it: one column, the check's.
    e('c',5,{kind:'pain',target:'right_knee',symptom:'pain',value:4,source:'digital-me'}),
  ];
  const points=timeline(entries,checks,{pains:{c5:[pain(4,'right_knee')]},since:new Date(Date.UTC(2026,11,5,8)).toISOString()});
  const panel=visitTrends(doc,h,points,{},null,{areas,questions});
  const plot=panel.byClass('vt-plot');
  assert.deepEqual(plot.find('b').map(n=>n.textContent),['N/A','6','4']);
  assert.equal(plot.find('button').filter(b=>b.attrs.class==='vt-entry').length,1);
  assert.match(plot.find('button')[1].attrs['aria-label'],/^Entry, /);
  assert.equal(plot.attrs['aria-label'],'Right knee · rating by check and entry');
  assert.match(panel.byClass('vt-result').textContent,/4\/10.*-2 points/);
  panel.choose(1);
  assert.deepEqual(panel.byClass('vt-plot').find('b').map(n=>n.textContent),['3','2','4']);
  assert.equal(panel.byClass('vt-pages'),undefined);
});
