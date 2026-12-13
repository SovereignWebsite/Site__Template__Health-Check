import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Q,visits,build,decide,rules,projection} from '../../site/designs/me/graph.mjs'
const read=p=>JSON.parse(readFileSync(new URL('../../'+p,import.meta.url)))
test('matches all 18 definitions and all four published fictional histories',()=>{
 assert.deepEqual(Q,read('site/data/questions.json').questions)
 assert.deepEqual(visits,read('docs/digital-me/examples/four-visits.json').visits)
})
test('an edit retracts a two-input suggestion and keeps provenance',()=>{
 const e=[{id:'wake_rested',value:false},{id:'sleep_quality',value:2}]
 assert.equal(build(e).route.next,'caffeine_drinks')
 const {graph,route}=build([...e,{id:'wake_rested',value:true}])
 assert.equal(route.next,'sleep_hours')
 assert.ok(graph.edges.some(e=>e.relation==='supersedes'))
 const ids=new Map(graph.nodes.map(n=>[n.id,n.type]))
 assert.equal(ids.size,graph.nodes.length)
 for(const {from,relation,to} of graph.edges){
  assert.ok(ids.has(from)&&ids.has(to))
  assert.equal(graph.ontology[ids.get(from)][relation],ids.get(to))
 }
})
test('history, priority, refusal, false and zero have distinct meanings',()=>{
 assert.equal(decide({sleep_hours:6}).rule,'r2')
 assert.equal(decide({sleep_hours:7.5}).rule,null)
 assert.equal(decide({wake_rested:null}).next,'energy')
 assert.equal(decide({exercise_days:0}).next,'sitting_hours')
 assert.equal(decide({wake_rested:false}).rule,'r3')
 assert.equal(decide({mood:1}).rule,null)
 assert.ok(!rules.some(r=>Q.find(q=>q.id===r.to).confidential))
})
test('routes terminate without revisiting or requiring sensitive questions',()=>{
 for(const visit of visits.concat({answers:{}})){
  const state={}
  for(let i=0;i<=18;i++){
   const {next}=decide(state)
   if(!next)break
   assert.ok(!(next in state))
   assert.equal(Q.find(q=>q.id===next).confidential,false)
   state[next]=visit.answers[next]?.value??null
  }
  assert.equal(decide(state).next,null)
 }
})
test('invalid IDs, out-of-range and mismatched types fail closed; viewer has only selected fields',()=>{
 for(const [id,value] of [['x',1],['sleep_hours',1.1],['energy',6],['smoking','false']])assert.throws(()=>build([{id,value}]))
 const v=projection({smoking:true,wake_rested:false,energy:null},['wake_rested','energy'])
 assert.equal(v.version,'1.0.0')
 assert.deepEqual(v.visits[0].answers,{wake_rested:{state:'value',value:false},energy:{state:'missing'}})
 assert.ok(!JSON.stringify(v).includes('smoking'))
})
test('actual UI switches paths, portrait sizes, graph and guide',async()=>{
 const handlers={},el={focus(){},getBoundingClientRect(){return {top:0}},scrollIntoView(){}}
 globalThis.document={querySelector:s=>el,querySelectorAll:()=>[],addEventListener:(k,fn)=>handlers[k]=fn}
 globalThis.window={scrollTo(){}}
 globalThis.innerHeight=850
 globalThis.location={search:''}
 globalThis.ResizeObserver=class{observe(){} disconnect(){}}
 await import('../../site/designs/me/me.mjs')
 const click=k=>handlers.click({target:{closest:()=>({dataset:{do:k}})},preventDefault(){}})
 for(const size of ['mini','full','split']){click('size:'+size);assert.ok(el.innerHTML.includes('pair '+size))}
 click('set:false');click('q:sleep_quality');click('set:2')
 assert.match(el.innerHTML,/Next · Caffeine/)
 click('map');click('focus:energy');click('select')
 assert.match(el.innerHTML,/1.0.0/)
 click('guide');click('example');click('rules')
 assert.match(el.innerHTML,/Rule workshop/)
 for(const q of Q){click('q:'+q.id);click('skip')}
 assert.match(el.innerHTML,/Review your check-in/)
})
