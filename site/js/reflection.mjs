// All statements use only the selected projection. No extra reads or diagnosis.
import {labels,stateLabel} from './graph-model.mjs'
import {formatValue} from './results.mjs'
const companions={
 sleep_hours:['sleep_quality','wake_rested','energy'],sleep_quality:['wake_rested','sleep_hours'],wake_rested:['sleep_quality','energy'],
 exercise_days:['steps_estimate','energy'],steps_estimate:['exercise_days','energy'],sitting_hours:['exercise_days','screen_time_hours'],
 stress:['mood','energy'],mood:['stress','social_contact'],energy:['wake_rested','exercise_days'],
 outdoor_minutes:['energy','exercise_days'],screen_time_hours:['sleep_hours','wake_rested']
}
const prompts={
 'Sleep':'What did you notice on waking and later that day?',
 'Activity':'Which days felt easier to move through? What was different?',
 'Wellbeing':'What stood out in your day at each visit?',
 'Food and drink':'Was this a usual week for meals and drinks?',
 'Habits':'What changed in your routine between these visits?'
}
const fmt=(q,c)=>c?.state!=='value'?stateLabel(c?.state??'missing'):q.type==='scale'?c.value+'/5':formatValue(q,c.value)
export function compare(snapshot,id,a,b){
 const q=snapshot.questions.find(item=>item.id===id)
 const start=snapshot.visits[a],end=snapshot.visits[b]
 const x=start.answers[id],y=end.answers[id]
 const label=labels[id]??q.text
 const before=fmt(q,x),after=fmt(q,y)
 let title=label+' · '+after
 if(a!==b){
  if(x.state!=='value'||y.state!=='value')title=label+' · '+before+' → '+after+' · no comparison'
  else if(x.value===y.value)title=label+' stayed at '+after
  else if(id==='sleep_hours')title='Sleep was '+Math.round(Math.abs(y.value-x.value)*60)+' minutes '+(y.value>x.value?'longer':'shorter')+' per night'
  else title=label+' changed from '+before+' to '+after
 }
 const related=[...new Set([...(companions[id]??[]),...snapshot.questions.filter(o=>o.section===q.section).map(o=>o.id)])]
  .filter(k=>k!==id).map(k=>snapshot.questions.find(o=>o.id===k)).filter(Boolean).slice(0,3)
 const details=related.map(o=>{
  const f=start.answers[o.id],l=end.answers[o.id]
  return (labels[o.id]??o.text)+' · '+(a!==b?fmt(o,f)+' → ':'')+fmt(o,l)
 })
 if(id==='sleep_hours'&&a!==b&&x.state==='value'&&y.state==='value'&&x.value!==y.value){
  const same=['sleep_quality','energy'].filter(k=>start.answers[k]?.state==='value'&&end.answers[k]?.state==='value'&&start.answers[k].value===end.answers[k].value)
  if(same.length)title+='. '+same.map(k=>labels[k]).join(' and ').toLowerCase().replace(/^./,x=>x.toUpperCase())+' stayed the same.'
 }
 let prompt=a===b?'Select two visits to see change over time.':x.state!=='value'||y.state!=='value'?'Choose two visits with recorded answers.':prompts[q.section]
 if(a!==b&&id==='sleep_hours'&&x.state==='value'&&y.state==='value'){
  const paired=k=>start.answers[k]?.state==='value'&&end.answers[k]?.state==='value'
  if(paired('sleep_quality')&&paired('wake_rested')){
   const quality=end.answers.sleep_quality.value-start.answers.sleep_quality.value
   const rested=Number(end.answers.wake_rested.value)-Number(start.answers.wake_rested.value)
   if(quality*rested<0){
    title=title.split('. ')[0]+(rested>0?'. You woke rested despite rating sleep lower.':'. You rated sleep higher but no longer woke rested.')
    prompt='What made the night feel different from the morning?'
   }
  }
 }
 return {title,before,after,details,prompt,related}
}
// The five pin positions correspond to the navigational marks in me-cover.svg.
// Keep the same targets and displayed interval when switching topics.
export function topicMap(h,topics,active,onPick){
 const names={'Sleep':'Sleep','Activity':'Activity','Food and drink':'Food','Habits':'Habits','Wellbeing':'Wellbeing'}
 return h('div',{class:'topic-figure',role:'group','aria-label':'Explore reported topics. Locations are illustrative.'},
  h('img',{src:'../assets/me-cover.svg',alt:'',width:200,height:270}),
  Object.keys(names).filter(t=>topics.includes(t)).map(t=>h('button',{type:'button',class:'topic-pin',
   'aria-label':t,'data-region':t,'aria-pressed':String(t===active),onclick:()=>onPick(t)},names[t])))
}
export function reflection(h,snapshot,expanded=false,bodyMap=false){
 const {questions,visits}=snapshot
 let a=Math.max(0,visits.length-2),b=visits.length-1
 let id=questions.find(q=>q.id==='sleep_hours')?.id??questions[0].id
 const area=h('section',{class:'reflection','aria-label':'What changed across visits'})
 const headline=h('div',{'aria-live':'polite',class:'insight'})
 const extra=h('div',{class:'comparison'})
 const more=h('button',{type:'button',class:'secondary',onclick:()=>{expanded=!expanded;draw()}})
 const picker=(label,values,selected,action)=>h('label',{},label,h('select',{onchange:e=>action(e.target.value)},values.map(([k,v])=>h('option',{value:String(k),selected:selected===k},v))))
 function draw(){
  const q=questions.find(item=>item.id===id),info=compare(snapshot,id,a,b)
  const time=a===b?visits[b].label:visits[a].label+' → '+visits[b].label
  headline.replaceChildren(h('span',{class:'eyebrow'},time),h('strong',{},info.title),
   h('span',{},(a!==b?info.before+' → '+info.after+' · ':'')+(info.details[0]??'Reported answer')))
  more.textContent=expanded?'Close comparison':'What changed?'
  more.setAttribute('aria-expanded',String(expanded))
  extra.hidden=!expanded
  if(!expanded)return
  const items=visits.map((v,i)=>[i,v.label])
  const controls=h('div',{class:'ag-row'},picker('Measure',questions.map(o=>[o.id,labels[o.id]??o.text]),id,v=>{id=v;draw()}),
   visits.length>1&&picker('From',items.slice(0,b),a,v=>{a=Number(v);draw()}),
   visits.length>1&&picker('To',items.slice(a+1),b,v=>{b=Number(v);draw()}))
  const key=docControlKey()
  function docControlKey(){return area.ownerDocument?.activeElement?.parentElement?.firstChild?.textContent}
  const history=h('div',{class:'trajectory'},visits.map((v,i)=>{
   const cell=v.answers[id]
   return h('div',{class:i===b?'latest':i===a?'baseline':''},h('small',{},v.label),
    cell.state==='value'&&q.max!=null?h('meter',{min:q.min,max:q.max,value:cell.value,'aria-label':v.label+' · '+fmt(q,cell)}):null,
    h('strong',{},fmt(q,cell)))
  }))
  const companionsList=info.related.map((o,i)=>h('button',{type:'button',class:'companion secondary',onclick:()=>{
   id=o.id;draw();extra.querySelector('select')?.focus({preventScroll:true})
  }},info.details[i],h('span',{'aria-hidden':'true'},'↗')))
  const evidence=h('div',{},controls,history,companionsList,
   h('p',{},h('strong',{},'Something to explore · '),info.prompt),
   h('small',{},'These are self-reports. A change cannot establish its cause or a physical effect. The 3D viewer below has its own controls.'))
  const map=bodyMap&&h('div',{class:'body-signal','data-topic':q.section},
   topicMap(h,questions.map(o=>o.section),q.section,topic=>{
    if(topic!==q.section)id=questions.find(o=>o.section===topic).id
    draw()
    extra.querySelector('.topic-pin[aria-pressed="true"]')?.focus({preventScroll:true})
   }),
   h('span',{},(labels[id]??q.text)+' · '+(a===b?'':info.before+' → ')+info.after),h('small',{},'Choose a topic · illustrative only'))
  extra.replaceChildren(h('div',{class:'compare-grid'},map,evidence))
  if(key)for(const child of controls.children)if(child.firstChild.textContent===key)child.querySelector('select')?.focus({preventScroll:true})
 }
 area.append(h('div',{class:'insight-row'},headline,more),extra)
 draw()
 return area
}
