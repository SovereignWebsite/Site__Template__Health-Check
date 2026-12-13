import {questions as Q,visits} from './data.mjs'
import {project} from '../../js/digital-me-adapter.mjs'
export {Q,visits}
export const topics=[...new Set(Q.map(q=>q.section))]
export const labels=['Duration','Sleep quality','Rested','Exercise','Steps','Sitting','Fruit & veg','Water','Caffeine','Meals','Alcohol','Smoking','Screen time','Stress','Mood','Energy','Connection','Outdoors']
export const by=id=>Q.find(q=>q.id===id)
export const name=id=>labels[Q.findIndex(q=>q.id===id)]
// Priorities are array order. All routes are editorial hypotheses.
export const rules=[
 [[[2,'=',false],[1,'≤',2]],8,'Explore the evening routine after two sleep answers.'],
 [[[0,'changed',null]],2,'Compare rest with the last visit after a change in hours.'],
 [[[2,'=',false]],1,'Ask about the experience of sleep before its duration.'],
 [[[1,'≤',3]],0,'Give the sleep rating some context.'],
 [[[2,'=',true]],15,'Move from waking up to the rest of the day.'],
 [[[15,'≤',2]],17,'Explore how the day is spent outdoors.'],
 [[[15,'≥',3]],3,'Continue with movement during the week.'],
 [[[3,'=',0]],5,'Ask about sitting even when there was no exercise.'],
 [[[3,'≥',1]],4,'Compare weekly exercise with everyday movement.'],
 [[[5,'≥',1]],12,'Explore a second part of the daily routine.'],
 [[[9,'=','irregular']],7,'Check in about drinks separately from meals.'],
 [[[7,'≥',0]],6,'Round out the food and drink topic.'],
 [[[14,'≤',3]],16,'Offer a question about everyday contact.']
].map(([when,to,why],i)=>({id:'r'+(i+1),when:when.map(([j,op,value])=>({id:Q[j].id,op,value})),to:Q[to].id,why}))
const roots=[2,15,3,9].map(i=>Q[i].id)
export const ontology={Session:{contains:'Visit',orders:'Event'},Visit:{records:'Observation'},Topic:{groups:'Question'},Question:{measures:'Concept'},Concept:{mapsTo:'Region'},Observation:{answers:'Question',supersedes:'Observation'},Rule:{requires:'Question',suggests:'Question'},Event:{creates:'Observation',uses:'Rule',offers:'Question'}}
export const regions=['Head','Legs','Centre','Hands','Chest']
export function decide(state,policy=rules){
 const available=id=>!Object.hasOwn(state,id)&&!by(id).confidential
 const matches=({id,op,value})=>{
  const v=state[id],last=visits.at(-1).answers[id]
  if(v==null||by(id).confidential)return false
  return op==='changed'?last.state==='value'&&last.value!==v:op==='='?v===value:op==='≤'?v<=value:op==='≥'&&v>=value
 }
 const eligible=policy.filter(r=>available(r.to)&&r.when.every(matches))
 const hit=eligible[0]
 const next=hit?.to??roots.find(available)??null
 return {next,rule:hit?.id??null,also:eligible.slice(1).map(r=>r.id),why:hit?.why??(next?'Start a new topic in this short check-in.':'The short route is complete. Other topics are optional.')}
}
export function build(events=[],policy=rules){
 const state={},nodes=[],edges=[],last={}
 const node=(id,type,props={})=>nodes.push({id,type,...props})
 const edge=(from,relation,to)=>edges.push({from,relation,to})
 node('session','Session')
 topics.forEach((label,i)=>{node('t'+i,'Topic',{label});node('b'+i,'Region',{label:regions[i]})})
 Q.forEach(q=>{
  const i=topics.indexOf(q.section)
  node('q:'+q.id,'Question',{definition:q})
  node('c:'+q.id,'Concept',{label:name(q.id)})
  edge('t'+i,'groups','q:'+q.id);edge('q:'+q.id,'measures','c:'+q.id);edge('c:'+q.id,'mapsTo','b'+i)
 })
 for(const r of policy){
  node(r.id,'Rule',{definition:r})
  r.when.forEach(w=>edge(r.id,'requires','q:'+w.id))
  edge(r.id,'suggests','q:'+r.to)
 }
 const record=(v,id,key,cell)=>{
  node(key,'Observation',cell);edge(v,'records',key);edge(key,'answers','q:'+id)
 }
 visits.concat({label:'Draft'}).forEach(({answers,label},i)=>{
  node('v'+i,'Visit',{label});edge('session','contains','v'+i)
  if(answers)for(const [id,cell] of Object.entries(answers))record('v'+i,id,'a'+i+':'+id,cell)
 })
 events.forEach(({id,value},i)=>{
  if(!by(id))throw Error('Unknown question')
  if(value!==null)project(Q,[{ids:[id],answers:{[id]:value}}])
  state[id]=value
  const a='draft:'+i,e='event:'+i
  record('v'+visits.length,id,a,value===null?{state:'skipped'}:{state:'value',value})
  if(last[id])edge(a,'supersedes',last[id])
  last[id]=a
  const result=decide(state,policy)
  node(e,'Event',{order:i+1});edge('session','orders',e);edge(e,'creates',a)
  if(result.rule)edge(e,'uses',result.rule)
  if(result.next)edge(e,'offers','q:'+result.next)
 })
 return {state,route:decide(state,policy),graph:{version:'design.graph/0.1',ontology,nodes,edges}}
}
// Explicit selection only. Never export rule traces to the viewer.
export function projection(state,ids){
 return project(Q,[{ids,answers:state}])
}
