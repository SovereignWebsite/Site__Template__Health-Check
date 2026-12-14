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

test('Saved symptoms stay separate by type and area, including zero and gaps', () => {
  const rows=[row(3),row(1),row(2)];
  const pains={ 1:[pain(6,'right_knee')], 2:[pain(5,'right_knee','stiff')], 3:[pain(0,'right_knee'),pain(3,'lower_back')], 4:[pain(9,'neck')] };
  const calls=[];
  const view=visitTrends(doc,h,rows,pains,(...args) => calls.push(args),{ areas });
  const plot=view.byClass('vt-plot'), result=view.byClass('vt-result');
  assert.equal(plot.attrs['aria-label'],'Right knee · pain by check');
  assert.deepEqual(rows.map(r => r.id),[3,1,2]);
  assert.deepEqual(plot.find('b').map(n=>n.textContent),['6','N/A','0']);
  assert.equal(plot.find('rect').length,2);
  assert.match(result.textContent,/0\/10.*-6 points.*6\/10/);
  plot.find('button')[1].attrs.onclick();
  assert.match(result.textContent,/No reading/);
  plot.find('button')[0].attrs.onclick();
  assert.match(result.textContent,/6\/10.*First reading/);
  assert.deepEqual(plot.find('button').map(b=>b.attrs['aria-pressed']),['true','false','false']);
  assert.equal(view.find('option').length,3);
  view.choose(1);
  view.byClass('vt-action').find('button')[0].attrs.onclick();
  view.choose(2);
  view.byClass('vt-action').find('button')[0].attrs.onclick();
  assert.deepEqual(calls,[['lower_back','pain'],['right_knee','stiff']]);
});

test('Recorded sides and older unsided entries never infer each other', () => {
  const view=visitTrends(doc,h,[row(1),row(2)],{
    1:[pain(5)], 2:[pain(8,'left_knee'),pain(4,'right_knee')],
  },()=>{}, {areas:[{id:'left_knee',label:'Left knee'},{id:'right_knee',label:'Right knee'}]});
  assert.deepEqual(view.find('option').map(o=>o.textContent),['Left knee · pain','Right knee · pain','Knees · pain']);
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
