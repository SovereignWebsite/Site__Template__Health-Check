import {test} from 'node:test'
import assert from 'node:assert/strict'
import {questions} from './helpers.mjs'
import {initial,decide,graphOf,revise,template,restore,stateLabel} from '../site/js/graph-model.mjs'
import {compare} from '../site/js/reflection.mjs'
import {project} from '../site/js/digital-me-adapter.mjs'
import {adaptive} from '../site/js/adaptive.mjs'

const graph=initial(questions)
test('a correction changes the winning rule, repeats are deterministic and every policy has a version',()=>{
 const state={wake_rested:false,sleep_quality:2}
 const d=decide(graph,state)
 assert.equal(d.next,'caffeine_drinks')
 assert.deepEqual(d,decide(graph,{sleep_quality:2,wake_rested:false}))
 assert.equal(decide(graph,{...state,wake_rested:true}).next,'sleep_hours')
 assert.equal(decide(graph,{sleep_hours:6},{sleep_hours:7}).rule,'R2')
 assert.equal(decide(graph,{sleep_hours:6},{}).rule,null)
 const second=revise(graph,graph.nodes,graph.rules.slice(1),1)
 assert.notEqual(second.version,d.version)
 assert.ok(second.rules.every(r=>r.version===second.version))
 assert.equal(decide(second,state).version,second.version)
 assert.equal(decide(second,state).next,'sleep_hours')
})
test('skip, false, zero, and sensitive values remain distinct',()=>{
 assert.equal(decide(graph,{wake_rested:null}).next,'energy')
 assert.equal(decide(graph,{wake_rested:false}).next,'sleep_quality')
 assert.equal(decide(graph,{exercise_days:0}).next,'sitting_hours')
 assert.deepEqual(decide(graph,{stress:5,mood:1}),decide(graph,{}))
 assert.deepEqual(['missing','withheld','skipped','open'].map(stateLabel),['Missing','Withheld','Skipped','Open'])
 const s={}
 for(let i=0;i<19;i++){
  const {next}=decide(graph,s)
  if(!next)return
  assert.ok(!(next in s))
  assert.ok(!questions.find(q=>q.id===next).confidential)
  s[next]=null
 }
 assert.fail('route failed to terminate')
})
test('typed graph references resolve and saved templates exclude answers and decisions',()=>{
 const s={wake_rested:false,energy:2}
 const x=graphOf(graph,s,[decide(graph,s)])
 const types=new Map(x.nodes.map(n=>[n.id,n.type]))
 for(const e of x.edges){
  assert.ok(types.has(e.to))
  assert.equal(x.ontology[types.get(e.from)][e.predicate],types.get(e.to))
 }
 const spec=template(graph)
 assert.deepEqual(Object.keys(spec),['schema','version','questions','rules'])
 assert.equal(decide(restore(spec,questions,2),s).next,'sleep_quality')
 for(const to of ['stress','wake_rested','unknown']){
  spec.rules[0].to=to
  assert.throws(()=>restore(spec,questions,3))
 }
})
test('comparison distinguishes reported change from stable experience and honours selection gaps',()=>{
 const ids=['sleep_hours','sleep_quality','energy']
 const a={sleep_hours:7.5,sleep_quality:3,energy:4}
 const b={...a,sleep_hours:8,stress:5}
 const v=project(questions,[{ids,answers:a},{ids,answers:b}])
 const info=compare(v,'sleep_hours',0,1)
 assert.match(info.title,/30 minutes longer/)
 assert.match(info.title,/stayed the same/)
 assert.doesNotMatch(JSON.stringify(info),/stress/i)
 const gaps=project(questions,[{ids:['energy'],answers:a},{ids,answers:{}}])
 const absent=compare(gaps,'sleep_hours',0,1)
 assert.match(absent.title,/Withheld → Missing/)
 assert.doesNotMatch(absent.title,/minutes/)
})
test('editor adds a question, connects it, replays it and reverts the graph without modifying the source catalogue',t=>{
 class E{
  constructor(tag){this.tagName=tag;this.children=[];this.events={}}
  setAttribute(k,v){this[k]=v}
  addEventListener(k,v){this.events[k]=v}
  append(...xs){this.children.push(...xs)}
  replaceChildren(...xs){this.children=xs}
  focus(){}
  remove(){}
  getBoundingClientRect(){return {top:50}}
  get all(){return [this,...this.children.flatMap(c=>c instanceof E?c.all:[])]}
  get text(){return [this.textContent,...this.children.map(c=>c instanceof E?c.text:c)].join('')}
 }
 const doc={createElement:t=>new E(t),createElementNS:(ns,t)=>new E(t),location:{hash:'#graph'},defaultView:{innerHeight:800,addEventListener(){},removeEventListener(){}}}
 const h=(t,props,...xs)=>{
  const e=new E(t)
  Object.assign(e,props)
  e.append(...xs.flat(Infinity).filter(x=>x!==false&&x!=null))
  if(t==='select')e.value=e.children.find(c=>c.selected)?.value??e.children[0].value
  return e
 }
 const answers={}
 const {root,dispose}=adaptive({doc,h,questions,answers,change:(q,v)=>{answers[q.id]=v}})
 t.after(()=>dispose())
 root.querySelector=()=>new E('h3')
 const click=t=>root.all.find(e=>e.tagName==='button'&&e.text===t).onclick()
 const field=t=>root.all.find(e=>e['aria-label']===t)
 field('New yes or no question').value='A different routine?'
 click('Add yes / no')
 field('Next question').value='sleep_hours'
 click('Add first-priority rule')
 click('Test question')
 click('Yes')
 assert.match(root.text,/sample\/2.2/)
 assert.match(root.text,/Your local rehearsal rule/)
 assert.deepEqual(answers,{})
 click('Graph studio')
 click('Undo graph edit')
 assert.match(root.text,/sample\/2.3/)
 assert.equal(questions.length,18)
})
test('the three example visits distinguish sleep quality from waking rested without adding hidden observations',async()=>{
 const {samples}=await import('../site/js/dashboard.mjs')
 const {syntheticUsers}=await import('../site/api/latest/synthetic.mjs')
 const series=samples.slice(-3).map((p,i)=>({
  answers:{...syntheticUsers(questions,1,2026+i)[0].response.answers,...p.answers},
  ids:['sleep_hours','sleep_quality','wake_rested','energy','exercise_days','water_glasses','screen_time_hours']
 }))
 const info=compare(project(questions,series),'sleep_hours',1,2)
 assert.match(info.title,/30 minutes longer/)
 assert.match(info.title,/woke rested despite rating sleep lower/)
 assert.deepEqual(info.details,['Sleep quality · 5/5 → 3/5','Rested · No → Yes','Energy · 4/5 → 4/5'])
 series[1].ids=series[1].ids.filter(id=>id!=='wake_rested')
 assert.doesNotMatch(compare(project(questions,series),'sleep_hours',1,2).title,/woke rested/)
})
test('the comparison keeps its endpoints when the measure changes',async()=>{
 const {reflection}=await import('../site/js/reflection.mjs')
 const h=(tag,attrs,...xs)=>({tag,...attrs,children:xs.flat(Infinity).filter(Boolean),
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},
  setAttribute(key,value){this[key]=value},querySelector(){return null},
  get all(){return [this,...this.children.flatMap(x=>x.all||[])]},
  get text(){return this.children.map(x=>x.text??x).join(' ')}
 })
 const ids=['sleep_hours','energy']
 const data=project(questions,[6,7,8].map((n,i)=>({ids,answers:{sleep_hours:n,energy:i+2}})))
 const view=reflection(h,data,true)
 assert.ok(!view.all.some(x=>x.tag==='img'),'no 2D figure')
 view.all.filter(x=>x.tag==='select')[1].onchange({target:{value:'0'}})
 view.all.filter(x=>x.tag==='select')[0].onchange({target:{value:'energy'}})
 assert.match(view.text,/Visit 1 → Visit 3/)
 assert.match(view.text,/Energy changed from 2\/5 to 4\/5/)
})

// Keeper integration (PR #10): routing is a pure function of the policy, the answers and the earlier visit; every
// recorded decision carries the policy version it was made under; the viewer beside the questions is the sandboxed
// Digital Me frame, never a 2D figure.
test('the same answers in any order give the same decisions, each stamped with its policy version',()=>{
 const steps=[['wake_rested',false],['sleep_quality',2],['caffeine_drinks',1],['energy',4]]
 const replay=(policy,order)=>{
  const state={}
  return order.map(([id,v])=>{state[id]=v;return decide(policy,{...state})})
 }
 const first=replay(graph,steps),again=replay(graph,steps)
 assert.deepEqual(first,again)
 assert.ok(first.every(d=>d.version===graph.version&&d.version==='sample/2'))
 const all=Object.fromEntries(steps)
 const shuffled=Object.fromEntries([...steps].reverse())
 assert.deepEqual(decide(graph,all),decide(graph,shuffled))
 // A revised policy stamps later decisions; decisions already made keep the version they were made under.
 const revised=revise(graph,graph.nodes,graph.rules.slice(2),7)
 assert.equal(revised.version,'sample/2.7')
 assert.ok(revised.rules.every(r=>r.version==='sample/2.7'))
 const later=replay(revised,steps)
 assert.ok(later.every(d=>d.version==='sample/2.7'))
 assert.ok(first.every(d=>d.version==='sample/2'))
 // Every rule in the shipped policy carries the version, and the graph's decisions keep theirs.
 assert.ok(graph.rules.length===13&&graph.rules.every(r=>r.version==='sample/2'))
 const g=graphOf(graph,all,first)
 assert.ok(g.nodes.filter(n=>n.type==='Decision').every(n=>n.decision.version==='sample/2'))
})
test('the check-in shows the Digital Me frame beside the question, labels the rules as unreviewed and offers the full form',t=>{
 class E{
  constructor(tag){this.tagName=tag;this.children=[];this.events={}}
  setAttribute(k,v){this[k]=v}
  addEventListener(k,v){this.events[k]=v}
  append(...xs){this.children.push(...xs)}
  replaceChildren(...xs){this.children=xs}
  focus(){}
  remove(){}
  getBoundingClientRect(){return {top:50}}
  get all(){return [this,...this.children.flatMap(c=>c instanceof E?c.all:[])]}
  get text(){return [this.textContent,...this.children.map(c=>c instanceof E?c.text:c)].join('')}
 }
 const doc={createElement:t=>new E(t),createElementNS:(ns,t)=>new E(t),location:{hash:''},
  defaultView:{innerHeight:800,addEventListener(){},removeEventListener(){}}}
 const h=(t,props,...xs)=>{const e=new E(t);Object.assign(e,props);e.append(...xs.flat(Infinity).filter(x=>x!==false&&x!=null));return e}
 const answers={}
 let full=0
 const {root,dispose}=adaptive({doc,h,questions,answers,change:(q,v)=>{answers[q.id]=v},fixed:()=>full++})
 t.after(()=>dispose())
 root.querySelector=()=>new E('h3')
 const frames=()=>root.all.filter(e=>e.tagName==='iframe')
 assert.match(root.text,/Example rules \(not reviewed\), version sample\/2/)
 assert.ok(!root.all.some(e=>e.tagName==='img'),'no 2D figure')
 // Before any answer: the fictional sample in the real frame.
 assert.equal(frames().length,1)
 assert.equal(frames()[0].sandbox,'allow-scripts')
 assert.match(root.text,/Three fictional visits · sample/)
 root.all.find(e=>e.tagName==='button'&&e.text==='No').onclick()
 assert.deepEqual(answers,{wake_rested:false})
 assert.equal(frames().length,1)
 assert.match(root.text,/This draft/)
 assert.match(root.text,/Head|head/)
 assert.match(root.text,/not a statement about that part of the body/)
 assert.doesNotMatch(root.text,/diagnos(is|e)|disease|clinical risk/i)
 root.all.find(e=>e.tagName==='button'&&e.text==='Full 18-question form').onclick()
 assert.equal(full,1)
})
