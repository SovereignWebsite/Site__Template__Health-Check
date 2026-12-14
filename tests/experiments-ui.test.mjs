// Controller smoke test. CSS and the physical size of touch targets still need a browser pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
class Element {
  children=[]; attrs={}; value=''; disabled=false; hidden=false;
  setAttribute(k,v) { this.attrs[k]=String(v); }
  get textContent() { return this.children.map(v=>v.textContent??v).join(''); }
  set textContent(t) { this.children=[String(t)]; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children=items; }
  addEventListener(k,fn) { this['on'+k]=fn; }
  focus() {}
  click() { assert.ok(!this.disabled&&!this.hidden); this.onclick(); }
  all() { return [this,...this.children.flatMap(c=>c instanceof Element?c.all():[])]; }
  querySelector(s) {
    return this.all().find(n=>s==='.entry'?n.attrs.class==='entry':n.attrs['aria-pressed']==='true');
  }
  reportValidity() { return true; }
  showModal() {this.open=true;}
  close() {this.open=false;}
}
test('in the Lab, changing side or shape retains the draft and the timeline can be replayed without saving again', async t=>{
  const html=readFileSync(new URL('../site/designs/experiments/index.html',import.meta.url),'utf8');
  const nodes=Object.fromEntries([...html.matchAll(/ id="([\w-]+)"/g)].map(m=>[m[1],new Element()]));
  const old=globalThis.document;
  t.after(()=>{if (old) globalThis.document=old; else delete globalThis.document;});
  globalThis.document={getElementById:id=>nodes[id],createElement:()=>new Element(),createElementNS:()=>new Element()};
  await import('../site/designs/experiments/experiments.mjs');
  const {art,scale,shape,focus,level,add,scrub,chart,undo,rows}=nodes;
  const knee=side=>art.all().find(n=>n.attrs['data-part']==='knees'&&n.attrs['data-side']===side);
  assert.equal(focus.textContent,'Left knee pain');
  scale.children[7].click();
  assert.equal(knee('left').attrs['data-level'],'7');
  knee('right').click();
  assert.equal(focus.textContent,'Right knee pain');
  assert.equal(level.textContent,'1');
  scale.children[0].click();
  add.click();
  shape.value='larger'; shape.onchange();
  nodes.back.click(); nodes.zoom.click(); knee('left').click();
  assert.equal(level.textContent,'7');
  assert.equal(knee('right').attrs['data-level'],'0');
  add.click();
  scale.children[3].click();
  assert.match(nodes.change.textContent,/4 points lower/);
  add.click();
  chart.children.at(-2).click();
  assert.equal(level.textContent,'7');
  assert.equal(add.disabled,true);
  scrub.value='0'; scrub.oninput();
  assert.equal(level.textContent,'8');
  nodes.latest.click();
  assert.equal(level.textContent,'3');
  nodes.fold.click();
  assert.equal(nodes.figure.hidden,true);
  undo.click();
  assert.equal(level.textContent,'7');
  nodes.manage.click();
  const boxes=rows.all().filter(el=>el.attrs.type==='checkbox');
  boxes.slice(0,2).forEach(b=>{b.checked=true;b.onchange();});
  rows.children[0].click();
  assert.equal(nodes.editor.open,true);
  assert.match(nodes.title.textContent,/2 entries/);
  nodes.fields.children.at(-1).click();
  assert.match(nodes.notice.textContent,/Removed 2/);
  undo.click();
  assert.equal(level.textContent,'7');
});
