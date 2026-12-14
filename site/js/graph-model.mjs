// Local graph of question definitions and conditional edges. The host owns the observations.
import {validateAnswers} from '../api/latest/questionnaire.mjs'
export const version='sample/2'
export const labels={sleep_hours:'Duration',sleep_quality:'Sleep quality',wake_rested:'Rested',exercise_days:'Exercise',steps_estimate:'Steps',sitting_hours:'Sitting',fruit_veg_portions:'Fruit & veg',water_glasses:'Water',caffeine_drinks:'Caffeine',meal_pattern:'Meals',alcohol_units:'Alcohol',smoking:'Smoking',screen_time_hours:'Screen time',stress:'Stress',mood:'Mood',energy:'Energy',social_contact:'Contact',outdoor_minutes:'Outdoors'}
export const regions={'Sleep':'Head','Activity':'Legs','Food and drink':'Centre','Habits':'Hands','Wellbeing':'Chest'}
export const stateLabel=s=>({missing:'Missing',withheld:'Withheld',skipped:'Skipped',open:'Open',value:'Answered'})[s]
export function initial(questions) {
 const links=[
  ['wake_rested','=',false,'caffeine_drinks','Explore drinks after two sleep answers.'],
  ['sleep_hours','changed',null,'wake_rested','Compare rest with the previous rehearsal visit.'],
  ['wake_rested','=',false,'sleep_quality','Ask about sleep quality before duration.'],
  ['sleep_quality','≤',3,'sleep_hours','Give the rating some context.'],
  ['wake_rested','=',true,'energy','Follow waking with daytime energy.'],
  ['energy','≤',2,'outdoor_minutes','Explore time outdoors.'],
  ['energy','≥',3,'exercise_days','Continue with movement.'],
  ['exercise_days','=',0,'sitting_hours','Explore time sitting even without exercise.'],
  ['exercise_days','≥',1,'steps_estimate','Compare exercise with everyday movement.'],
  ['sitting_hours','≥',1,'screen_time_hours','Explore a second part of the daily routine.'],
  ['meal_pattern','=','irregular','water_glasses','Consider drinks separately from meals.'],
  ['water_glasses','≥',0,'fruit_veg_portions','Round out food and drink.'],
  ['social_contact','=','rarely','outdoor_minutes','Explore another part of the week.']
 ]
 const rules=links.map(([id,op,value,to,why],i)=>({key:'R'+(i+1),version,when:[{id,op,value}],to,why}))
 rules[0].when.push({id:'sleep_quality',op:'≤',value:2})
 return {version,nodes:questions.map(q=>({...q,label:labels[q.id]})),rules}
}
export const valid=(q,v)=>validateAnswers([q],{[q.id]:v}).ok
export function revise(g,nodes,rules,serial){
 const ver=version+'.'+serial
 const allowed=id=>nodes.find(q=>q.id===id&&!q.confidential)
 for(const r of rules){
  if(!allowed(r.to)||!r.when.length)throw Error('Choose a non-sensitive destination.')
  for(const c of r.when){
   const q=allowed(c.id)
   if(!q||c.id===r.to)throw Error('Choose two different non-sensitive questions.')
   if(c.op!=='changed'&&(!valid(q,c.value)||!(c.op==='='||(['number','scale'].includes(q.type)&&['≥','≤'].includes(c.op)))))throw Error('Check the condition and range.')
  }
 }
 return {version:ver,nodes,rules:rules.map(r=>({...r,version:ver}))}
}
export function decide(g,state,previous={}){
 const open=id=>state[id]===undefined
 const hit=g.rules.find(r=>open(r.to)&&r.when.every(({id,value,op})=>{
  const v=state[id]
  if(v==null||!valid(g.nodes.find(q=>q.id===id),v))return false
  if(op==='changed')return previous[id]!=null&&v!==previous[id]
  return op==='='?v===value:op==='≤'?v<=value:v>=value
 }))
 const next=hit?.to??['wake_rested','energy','exercise_days','meal_pattern'].find(open)??null
 return {version:g.version,rule:hit?.key??null,next,why:hit?.why??(next?'Start another topic in this short route.':'You have reached the end of this short route.')}
}
export function graphOf(g,state,events){
 const nodes=[],edges=[]
 const node=(id,type,data={})=>nodes.push({id,type,...data})
 const edge=(from,predicate,to)=>edges.push({from,predicate,to})
 node('draft','Visit')
 for(const topic of new Set(g.nodes.map(q=>q.section))){
  node(topic,'Topic');node('marker:'+topic,'Region',{label:regions[topic]})
  edge(topic,'mapsTo','marker:'+topic)
 }
 for(const q of g.nodes){
  node(q.id,'Question',{definition:q});edge(q.section,'groups',q.id)
  node('concept:'+q.id,'Concept',{label:q.label});edge(q.id,'measures','concept:'+q.id)
  if(state[q.id]!==undefined){
   const a='a:'+q.id
   node(a,'Observation',{value:state[q.id],state:state[q.id]===null?'skipped':'value'})
   edge('draft','records',a);edge(a,'answers',q.id)
  }
 }
 for(const rule of g.rules){
  node(rule.key,'Rule',{rule})
  for(const w of rule.when)edge(w.id,'triggers',rule.key)
  edge(rule.key,'offers',rule.to)
 }
 events.forEach((e,i)=>{
  node('e:'+i,'Decision',{decision:e});edge('draft','made','e:'+i)
  if(e.next)edge('e:'+i,'suggests',e.next)
 })
 const ontology={Visit:{records:'Observation',made:'Decision'},Topic:{mapsTo:'Region',groups:'Question'},Question:{measures:'Concept',triggers:'Rule'},Rule:{offers:'Question'},Observation:{answers:'Question'},Decision:{suggests:'Question'}}
 return {schema:'design.graph/0.2',ontology,version:g.version,nodes,edges}
}

export function template(g){
 return {schema:'question-template/1',version:g.version,
  questions:g.nodes.map(q=>({id:q.id,label:q.label,section:q.section,...(q.local?{prompt:q.text}:{})})),
  rules:g.rules.map(r=>({when:r.when,to:r.to}))}
}
// Import only the editable vocabulary. Restore sensitive flags and value types from the host.
export function restore(data,catalogue,serial){
 const fail=()=>{throw Error('Use a valid rehearsal template.')}
 const text=(s,max)=>typeof s==='string'&&s.trim()&&s.length<=max
 if(data?.schema!=='question-template/1'||!Array.isArray(data.questions)||data.questions.length>30||
    !Array.isArray(data.rules)||data.rules.length>64)fail()
 const ids=new Set()
 const nodes=data.questions.map(({id,label,section,prompt})=>{
  if(!text(id,32)||ids.has(id)||!text(label,19)||!Object.hasOwn(regions,section)||typeof section!=='string')fail()
  ids.add(id)
  const original=catalogue.find(q=>q.id===id)
  if(original)return {...original,label,section}
  if(!/^custom[0-9]{1,9}$/.test(id)||!text(prompt,160))fail()
  return {id,label,section,text:prompt,type:'boolean',local:true}
 })
 if(!catalogue.every(q=>ids.has(q.id)))fail()
 const rules=data.rules.map(({when,to},i)=>{
  if(!Array.isArray(when)||!when.length||when.length>4)fail()
  return {key:'I'+(i+1),why:'Imported rehearsal rule.',to,when:when.map(({id,op,value})=>{
   if(op==='changed'&&value!==null)fail()
   return {id,op,value}
  })}
 })
 return revise({},nodes,rules,serial)
}
