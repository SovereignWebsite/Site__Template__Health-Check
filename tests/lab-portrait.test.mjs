import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labPortrait } from '../site/designs/experiments/portrait.mjs';

class Node {
  attrs={};
  children=[];
  constructor(tag) { this.tag=tag; }
  setAttribute(k,v) { this.attrs[k]=v; }
  append(...v) { this.children.push(...v); }
  replaceChildren(...v) { this.children=v; }
  addEventListener(k,fn) { this[k]=fn; }
  all() { return [this,...this.children.flatMap(c=>c instanceof Node ? c.all() : [])]; }
}
const ui=()=>{
  const taps=[];
  const {figure,render}=labPortrait({createElementNS:(_,tag)=>new Node(tag)},(...args)=>taps.push(args));
  const target=(area,side='')=>figure.all().find(n=>n.attrs['data-part']===area && n.attrs['data-side']===side);
  const xy=n=>n.attrs.transform.slice(10,-1).split(' ').map(Number);
  return {figure,render,target,taps,xy};
};

test('the lab preserves the person’s own side and rating as the portrait turns',()=>{
  const {figure,render,target,taps,xy}=ui();
  const marks=[{area:'knees',side:'left',level:0},{area:'knees',side:'right',level:7},{area:'hips',level:4}];
  for (const view of ['front','back']) {
    render({area:'knees',side:'left',view,marks});
    for (const part of ['knees','hips','shoulders','arms','elbows','wrists_hands','ankles_feet']) {
      const left=target(part,'left'),right=target(part,'right');
      assert.equal(xy(left)[0]>xy(right)[0],view==='front');
      left.click();
      right.click();
      assert.deepEqual(taps.splice(0),[[part,'left'],[part,'right']]);
    }
    assert.equal(target('knees','left').attrs['data-level'],'0');
    assert.equal(target('knees','right').attrs['data-level'],'7');
    assert.equal(target('hips','left').attrs['data-level'],'');
    assert.equal(target('hips','right').attrs['data-level'],'');
    assert.equal(Boolean(target('chest')),view==='front');
    assert.equal(Boolean(target('lower_back')),view==='back');
    assert.equal(Boolean(target('upper_back')),view==='back');
    assert.match(figure.attrs['aria-label'],/Selected left knee, 0 of 10/);
  }
  target('lower_back').click();
  assert.deepEqual(taps,[['lower_back',null]]);
});

test('the four adult studies change the skeleton while keeping the selected target in the zoomed frame',()=>{
  const {figure,render,target,xy}=ui(), profiles=new Set();
  for (const shape of ['male','female','smaller','larger']) {
    render({shape});
    assert.equal(figure.attrs.viewBox,'0 0 300 470');
    profiles.add(target('shoulders','left').attrs.transform);
    for (const [area,side] of [['knees','left'],['wrists_hands','right'],['ankles_feet','left'],['head',null],['lower_back',null]]) {
      render({shape,view:'back',area,side,zoom:true});
      const [x,y,w,h]=figure.attrs.viewBox.split(' ').map(Number);
      const [cx,cy]=xy(target(area,side??''));
      assert.ok(w<300 && h<470);
      assert.ok(cx>=x+22 && cx<=x+w-22 && cy>=y+22 && cy<=y+h-22);
    }
  }
  assert.equal(profiles.size,4);
});
