import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readJSON,questions } from './helpers.mjs';
import { buildGraph, current, sampleAt, key, prompts, contributions } from '../site/js/twin-graph.mjs';
import { frame,project,pick } from '../site/js/twin-mesh.mjs';
import { mountObservatory } from '../site/js/observatory.mjs';
const map=readJSON('site/api/latest/data/body-map.json');
const directory=readJSON('site/data/agents.json');

test('areas, real weighted links, second hops, decision conditions and observations use resolvable IDs',()=>{
  const g=buildGraph(questions,map,sampleAt(5),{wake_rested:false,exercise_days:0});
  const ids=new Set(g.nodes.map(n=>n.id));
  assert.equal(ids.size,g.nodes.length);
  assert.ok(g.edges.every(e=>ids.has(e.from)&&ids.has(e.to)));
  assert.equal(g.mapped.length,Object.values(map.questions).flat().filter(e=>e.weight>0).length);
  assert.deepEqual(g.questionsFor('right_knee').map(q=>q.id),['exercise_days','steps_estimate','energy']);
  assert.ok(g.peers('steps_estimate').find(p=>p.q.id==='energy').shared.includes('left_knee'));
  assert.equal(g.edges.filter(e=>e.to==='R1').length,2);
  assert.equal(g.edges.filter(e=>e.relation==='answers').length,2);
  assert.equal(g.edges.filter(e=>e.relation==='followedBy').length,30);
});
test('3D geometry and picking preserve patient sides and expose every area',()=>{
  const seen=new Set();
  for(const [a,inside] of [[0,false],[180,false],[0,true],[90,false],[270,false]]){
    const pts=project(a,inside);
    for(const {id,p:[x,y]} of pts){
      assert.equal(pick(pts,x,y),id);seen.add(id);
      if(id==='right_knee'&&[0,180].includes(a))assert.equal(x<150,a===0);
    }
    assert.equal(pick(pts,5,5),null);
    const pixels=frame(a,1);
    assert.equal(pixels.length,300*470*4);
    assert.ok(pixels.filter((v,i)=>i%4===3&&v===255).length>10000);
  }
  assert.deepEqual(seen,new Set(map.areas.map(a=>a.id)));
  assert.notDeepEqual(frame(0,1),frame(90,1));
});
test('three kinds coexist, zero is a reading, injury follow-ups depend on the specific report',()=>{
  const knee=map.areas.find(a=>a.id==='right_knee'), v=current(sampleAt(5));
  assert.deepEqual(['pain','stiff','weak'].map(k=>v.get(key(knee.id,k))),[3,2,0]);
  assert.equal(v.get(key('left_knee','pain')),1);
  assert.deepEqual(prompts(knee,'pain',0,{injury:'Yes'}),[]);
  assert.equal(prompts(knee,'pain',6,{injury:'Yes'}).length,4);
  assert.equal(prompts(knee,'pain',6,{injury:'No'}).length,3);
});
test('PR participants are backed by the keeper export',()=>{
  const prs=contributions(directory);
  const handover=prs.find(p=>p.number===20);
  assert.ok(handover.people.get('cg-1.design').includes('Submitted'));
  assert.ok(handover.people.get('cl-1.health.template').includes('Landed'));
  assert.equal(prs.length,directory.pull_requests.length);
});
class Element{
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.on={};this.style={setProperty(){}};}
  append(...xs){this.children.push(...xs);}
  replaceChildren(...xs){this.children=xs;}
  set textContent(s){this.children=[s];}
  get textContent(){return this.children.map(c=>c?.textContent??String(c)).join('');}
  setAttribute(k,v){this.attrs[k]=String(v);}
  getAttribute(k){return this.attrs[k];}
  addEventListener(k,v){this.on[k]=v;}
  contains(x){return this.all().includes(x);}
  all(){return [this,...this.children.flatMap(n=>n instanceof Element?n.all():[])];}
}
test('explorer covers touch paths, reversing an injury branch, edits, rule navigation, timeline and public agents',async t=>{
  const make=tag=>new Element(tag);
  globalThis.document={createElement:make,createElementNS:(_,tag)=>make(tag)};
  t.after(()=>{delete globalThis.document;});
  t.mock.method(globalThis,'fetch',async url=>{assert.match(url.href,/data\/agents.json/);return {ok:true,json:async()=>directory};});
  const root=make('div'),edited=[];
  const app=mountObservatory(root,questions,map,(...a)=>edited.push(a));
  const get=id=>root.all().find(e=>e.attrs['data-id']===id);
  const click=id=>{assert.ok(get(id),id);get(id).on.click();};
  const set=(id,value)=>get(id).on.change({target:{value}});
  click('edit');assert.deepEqual(edited,[['steps_estimate','right_knee']]);
  click('level-6');set('injury','Yes');assert.ok(get('event'));
  set('Figure shape','female');set('Figure size','larger');
  assert.ok(get('event'));assert.equal(get('kind-pain').textContent,'● Pain6');
  assert.equal(get('Body area').value,'right_knee');
  assert.match(root.all().find(e=>e.tag==='canvas').attrs['aria-label'],/Female, Larger/);
  click('trace');assert.ok(get('prompt-event'));click('prompt-event');
  set('Body area','left_knee');assert.ok(!get('event'));
  set('Body area','right_knee');assert.ok(get('event'));
  set('injury','No');assert.ok(!get('event'));
  click('level-0');assert.ok(!get('injury'));
  click('mode-history');click('point-5');assert.equal(get('kind-pain').textContent,'● Pain3');
  click('point-6');assert.equal(get('kind-pain').textContent,'● Pain6');
  click('point-7');assert.equal(get('kind-pain').textContent,'● Pain0');
  click('mode-network');click('star-energy');assert.ok(get('mapped-left_knee'));
  // Review HC59-2: the network's role=button marks answer Enter and Space, and ignore other keys.
  for(const key of ['Enter',' ']){
    click('mode-network');const star=root.all().find(e=>/^star-/.test(e.attrs['data-id']||'')&&e.attrs.role==='button');
    let stopped=false;star.on.keydown({key,preventDefault:()=>{stopped=true;}});assert.ok(stopped,key);
  }
  {click('mode-network');const star=root.all().find(e=>/^star-/.test(e.attrs['data-id']||''));let stopped=false;star.on.keydown({key:'a',preventDefault:()=>{stopped=true;}});assert.equal(stopped,false);}
  click('mode-rules');click('R1');assert.ok(get('from-wake_rested'));
  click('mode-history');set('day','2');assert.match(root.textContent,/Sample day 15/);
  click('mode-body');click('Front');click('Back');click('Inside');assert.match(root.textContent,/Brain/);
  click('reset');
  assert.equal(get('Figure shape').value,'neutral');assert.equal(get('Figure size').value,'regular');
  const override=structuredClone(map);override.questions.steps_estimate=[];
  app.update(override);assert.equal(get('q-steps_estimate'),undefined);
  click('mode-agents');await new Promise(resolve=>setImmediate(resolve));
  assert.match(root.textContent,/contributions|Contributions/);click('older');click('newer');
});
