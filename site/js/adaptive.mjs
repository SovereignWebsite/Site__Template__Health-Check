import {samples} from './dashboard.mjs'
import {syntheticUsers} from '../api/latest/synthetic.mjs'
import {reflection} from './reflection.mjs'
import {initial,revise,template,restore,graphOf,decide,stateLabel,valid,regions} from './graph-model.mjs'
import {canvas} from './graph-canvas.mjs'
import {selection,project,portrait} from './digital-me.mjs'
import {formatValue} from '../api/latest/results.mjs'
import {rangeHint} from '../api/latest/questionnaire.mjs'

export function adaptive({doc,h,questions,answers,previous={},change,fixed,sample,tools,entry=doc.location?.hash}){
 const box=(cls,...xs)=>h('div',{class:cls},...xs)
 const button=(text,onclick,cls='secondary',active)=>h('button',{type:'button',class:cls,onclick,'aria-pressed':active==null?null:String(active)},text)
 const hint=text=>h('p',{class:'hint'},text)
 const row=(...items)=>box('ag-row',...items)
 const tag=text=>h('p',{class:'eyebrow'},text)
 const head=text=>h('h3',{},text)
 const root=box('adaptive'),bar=box('ag-bar'),body=box('ag-body'),note=h('div',{role:'status',class:'ag-note'})
 let autoDemo=entry==='#changes'
 const custom={},log=[],positions={},history=[]
 let serial=0,g=initial(questions),screen=({'#graph':'Graph studio','#overview':'Overview','#decisions':'Decisions'})[entry]||'Check-in',id='wake_rested',zoom=0,mode='Compact',viewer,chosen=null
 const state=()=>({...answers,...custom})
 const qFor=k=>g.nodes.find(q=>q.id===k)
 const val=q=>state()[q.id]
 const fmt=(q,v)=>v===null?'Skipped':v===undefined?'Not answered yet':q.type==='scale'?v+' / '+q.max:formatValue(q,v)
 const explain=r=>r.when.map(c=>qFor(c.id).label+' '+(c.op==='changed'?'changed':c.op+' '+fmt(qFor(c.id),c.value))).join(' and ')
 const tabs=()=>['Check-in','Overview','Graph studio','Decisions'].map(t=>button(t,()=>{screen=t;draw()},'secondary',screen===t))
 const record=(action,details={})=>log.push({action,...details,...decide(g,state(),previous)})
 const pick=k=>{
  id=k;screen='Check-in';draw()
  const prompt=root.querySelector('.ag-prompt')
  prompt.tabIndex=-1;prompt.focus({preventScroll:true})
  const {top}=prompt.getBoundingClientRect()
  if(top<0||top>doc.defaultView.innerHeight-150)prompt.scrollIntoView({block:'center'})
 }
 const stop=()=>{viewer?.dispose();viewer=null}
 function answer(q,v){
  if(v!==null&&!valid(q,v)){note.textContent='Use a value in the range shown.';return}
  if(q.local)custom[q.id]=v
  else change(q,v)
  record('answer',{id:q.id,value:v})
  draw()
  const route=log.at(-1)
  note.textContent=q.label+' · '+fmt(q,v)+' · '+(route.next?'Next up: '+qFor(route.next).label:'Short route complete')
 }
 const select=(label,options,current,onchange)=>{
  const s=h('select',{'aria-label':label},options.map(([k,v])=>h('option',{value:String(k),selected:k===current},v)))
  if(onchange)s.addEventListener('change',()=>onchange(s.value))
  return s
 }
 const input=(q,v)=>h('input',{type:'number',min:q.min,max:q.max,step:q.step,required:true,value:v??'',autocomplete:'off','aria-label':q.label})
 const choices=q=>q.options??(q.type==='boolean'?[{value:true,label:'Yes'},{value:false,label:'No'}]:[1,2,3,4,5].map(value=>({value,label:String(value)})))
 function control(q){
  if(q.type==='number'){
   const n=input(q,val(q))
   return h('form',{onsubmit:e=>{e.preventDefault();answer(q,n.valueAsNumber)}},hint(rangeHint(q)),row(n,h('button',{type:'submit'},'Apply')))
  }
  return box('ag-choice',row(choices(q).map(o=>button(o.label,()=>answer(q,o.value),'secondary',val(q)===o.value))),
   q.labels&&hint('1 = '+q.labels.min+' · 5 = '+q.labels.max))
 }
 function next(){
  const d=decide(g,state(),previous),r=g.rules.find(r=>r.key===d.rule)
  return box('ag-next',tag(d.rule?'Suggested · '+d.rule:'Short route'),
   head(d.next?qFor(d.next).text:'Short route complete'),
   hint((r?explain(r)+'. ':'')+d.why),
   row(d.next?button('Ask next →',()=>pick(d.next),'primary'):button('Review draft',()=>{screen='Overview';draw()},'primary'),
    button('Why this?',()=>{screen='Decisions';draw()},'quiet')))
 }
 function check(){
  const q=qFor(id),route=decide(g,state(),previous)
  const area=box('ag-question',tag(q.section+(q.local?' · custom sample':q.confidential?' · sensitive, optional':'')),
   h('h3',{class:'ag-prompt'},q.text),control(q),
   row(h('strong',{},fmt(q,val(q))),button('Skip',()=>answer(q,null),'quiet')),
   previous[id]!=null&&hint('Previous rehearsal · '+fmt(q,previous[id])),
   route.next===id?hint('Answer or skip to reveal the follow-up. You can revisit any question.'):next())
  const panel=box('ag-view')
  const stage=box('ag-stage')
  // Digital Me beside the questions: the PR #9 viewer in its sandboxed frame, fed through project() with the draft's
  // answered catalogue questions (and the last saved rehearsal check as an earlier visit). Skipped, custom and open
  // questions never cross. Before any answer, three fictional visits show what it does.
  function live(){
   stop()
   const series=draftSeries()
   if(series)open(series,series.length>1?'Your last rehearsal check and this draft':'This draft')
   else demo('Answer a question to see your draft here. Until then: three fictional visits.')
  }
  function draftSeries(){
   const ids=questions.filter(n=>answers[n.id]!=null&&valid(n,answers[n.id])&&(!chosen||chosen.includes(n.id))).map(n=>n.id)
   if(!ids.length)return null
   const only=a=>Object.fromEntries(ids.filter(k=>a[k]!=null).map(k=>[k,a[k]]))
   return [...(previous&&Object.keys(previous).length?[{answers:only(previous),ids}]:[]),{answers:only(answers),ids}]
  }
  function demo(note){
   // The same three fictional visits as /visit/?example=1, with a small projection.
   const series=samples.slice(-3).map((point,i)=>{
    const {response}=syntheticUsers(questions,1,2026+i)[0]
    const answers={...response.answers,...point.answers}
    return {answers,ids:['sleep_hours','sleep_quality','wake_rested','energy','exercise_days','water_glasses','screen_time_hours']}
   })
   open(series,'Three fictional visits · sample',true,note)
  }
  function choose(){
   stop()
   const ready=questions.filter(n=>answers[n.id]!=null&&valid(n,answers[n.id]))
   stage.replaceChildren(selection(doc,ready,[{label:'This draft',answers}],rows=>{
    chosen=rows[0].ids
    live()
   },live))
  }
  function open(s,label,expanded=false,note=''){
   const snapshot=project(questions,s)
   viewer=portrait(doc,snapshot)
   const draft=!note
   stage.replaceChildren(row(h('strong',{},label),
     draft?button('Change selection',choose):null,
     draft&&chosen?button('Show every answer',()=>{chosen=null;live()},'quiet'):null),
    note&&hint(note),
    draft&&hint('Question map · '+q.label+' → '+q.section+' → '+regions[q.section]+
     (q.local?' · Local question only':!snapshot.questions.some(n=>n.id===id)?' · Outside this view':' · '+fmt(q,val(q)))),
    viewer.view,reflection(h,snapshot,expanded),navigation())
  }
  // Topic shortcuts with their place on the figure: a mapping for finding your way, never a statement about the body.
  function navigation(){
   const topics=Object.keys(regions).filter(t=>g.nodes.some(n=>n.section===t))
   const chooseTopic=t=>{
    const f=g.nodes.filter(n=>n.section===t)
    pick((f.find(n=>!n.confidential&&val(n)===undefined)??f[0]).id)
   }
   const qs=g.nodes.filter(n=>n.section===q.section)
   return box('ag-nav',
    box('ag-links',topics.map(t=>button(t+' · '+regions[t].toLowerCase()+' · '+g.nodes.filter(n=>n.section===t&&val(n)!=null).length,()=>chooseTopic(t),'secondary',q.section===t))),
    hint('Each topic has a place on the figure (Sleep at the head, for example). The place is a mapping for finding your way, not a statement about that part of the body.'),
    row(qs.map(n=>button(n.label,()=>pick(n.id),'secondary',n.id===id))))
  }
  function resize(size){
   mode=size
   pair.className='ag-pair ag-'+mode.toLowerCase()
   for(const b of sizes.children)b.setAttribute('aria-pressed',String(b.textContent===size))
  }
  const sizes=row(...['Compact','Full'].map(m=>button(m,()=>resize(m),'secondary',mode===m)))
  panel.append(row(head('Digital Me'),sizes),stage)
  const pair=box('ag-pair ag-'+mode.toLowerCase(),area,panel)
  if(autoDemo){autoDemo=false;resize('Full');demo('Three fictional visits. Your own draft appears here once you answer.')}else live()
  return pair
 }
 function overview(){
  return box('ag-overview',...Object.keys(regions).map(t=>box('ag-topic',head(t),g.nodes.filter(q=>q.section===t).map(q=>
   button(q.label+' · '+fmt(q,val(q)),()=>pick(q.id),'secondary')))))
 }
 function commit(nodes,rules,message){
  try{
   const next=revise(g,nodes,rules,++serial)
   history.push(g);g=next;record('policy');draw();note.textContent=message
  }catch(e){note.textContent=e.message}
 }
 function edit(){
  const q=qFor(id),options=g.nodes.map(n=>[n.id,n.label])
  const grid=box('ag-grid')
  const map=canvas(doc,g,id,state(),positions,k=>{
   const left=map.scrollLeft,top=map.scrollTop
   id=k;draw()
   const updated=root.querySelector('.graph-scroll')
   updated.scrollLeft=left;updated.scrollTop=top
   updated.querySelector('.current')?.focus({preventScroll:true})
  },zoom)
  const zooms=[[-1,'Fit'],[0,'Focus'],[.5,'50%'],[.75,'75%'],[1,'100%'],[1.25,'125%']]
  const nodeList=select('Question',options,id,k=>{id=k;draw()})
  const label=h('input',{type:'text',maxlength:19,value:q.label,'aria-label':'Short label'})
  const topic=select('Topic',Object.keys(regions).map(t=>[t,t]),q.section)
  const customText=h('input',{type:'text',maxlength:160,'aria-label':'New yes or no question',placeholder:'Write a yes or no question'})
  const editor=box('ag-editor',tag('Question node'),nodeList,hint(q.text),
   h('label',{},'Display label',label),h('label',{},'Topic',topic),
   hint('Question map · '+q.section+' → '+regions[q.section]+'. Editing the topic changes the local route map only. The 3D viewer uses the original catalogue.'),
   row(button('Apply node',()=>{
    if(!label.value.trim()){note.textContent='Enter a short label.';return}
    commit(g.nodes.map(n=>n===q?{...n,label:label.value.trim(),section:topic.value}:n),g.rules,'Updated the rehearsal label and topic.')
   }),button('Test question',()=>pick(q.id),'primary')))
  const candidates=g.nodes.filter(n=>!n.confidential&&n!==q)
  if(!q.confidential){
   const dest=select('Next question',candidates.map(n=>[n.id,n.label]))
   const numeric=['number','scale'].includes(q.type)
   const op=select('Comparison',(numeric?['=','≤','≥']:['=']).map(v=>[v,v]))
   const cmp=numeric?input(q,q.min):select('Condition',choices(q).map(o=>[o.value,o.label]))
   editor.append(head('Connect questions'),h('label',{},'If '+q.label,op),cmp,h('label',{},'Then ask',dest),button('Add first-priority rule',()=>{
    if(g.rules.length>=64){note.textContent='Remove a rule before adding another.';return}
    const v=numeric?cmp.valueAsNumber:q.type==='boolean'?cmp.value==='true':cmp.value
    const r={key:'L'+(serial+1),when:[{id,op:op.value,value:v}],to:dest.value,why:'Your local rehearsal rule.'}
    commit(g.nodes,[r,...g.rules],'Rule added. Test the source question to try it.')
   }))
  }else editor.append(hint('Sensitive prompts are available by choice only.'))
  editor.append(head('Add a local question'),customText,button('Add yes / no',()=>{
   const text=customText.value.trim()
   if(!text||g.nodes.length>=30){note.textContent='Enter a question. Up to 12 local questions are supported.';return}
   while(qFor('custom'+(serial+1)))serial++
   id='custom'+(serial+1)
   commit([...g.nodes,{id,text,type:'boolean',label:text.slice(0,19),section:topic.value,local:true}],g.rules,'Local only. Connect a rule or select Test question.')
  }),hint('Custom questions stay in this rehearsal. Only the original catalogue can enter a save or viewer selection.'))
  const exchange=h('textarea',{'aria-label':'Template JSON',placeholder:'Paste a template here or generate a copy.'})
  editor.append(h('details',{},h('summary',{},'Reuse this template'),
    hint('Only labels, topics, custom prompts and rules. Leave personal details out. Loading replaces custom answers.'),
    button('Generate template',()=>{exchange.value=JSON.stringify(template(g),null,2);exchange.select()}),
    exchange,button('Load template',()=>{
     try{
      if(exchange.value.length>60000)throw Error()
      const imported=restore(JSON.parse(exchange.value),questions,serial+1)
      for(const key of Object.keys(custom))delete custom[key]
      id='wake_rested'
      commit(imported.nodes,imported.rules,'Template loaded. Standard answers kept.')
     }catch{note.textContent='Could not load this template. Check the JSON and question types.'}
    })))
  const incident=g.rules.filter(r=>r.to===id||r.when.some(w=>w.id===id))
  grid.append(box('ag-network',row(zooms.map(([z,l])=>button(l,()=>{zoom=z;draw()},'secondary',z===zoom))),
   map,hint('Select a node to inspect it. Use a percentage view to drag nodes. Scroll the background to pan.'),
   head('Connected rules'),incident.length?incident.map(r=>box('ag-edge',h('span',{},r.key+' · '+explain(r)+' → '+qFor(r.to).label),
    button('Remove '+r.key,()=>commit(g.nodes,g.rules.filter(t=>t!==r),'Removed '+r.key),'quiet'))):hint('No connections yet.'),
   history.length?button('Undo graph edit',()=>{
    const before=history.pop()
    g=revise(before,before.nodes,before.rules,++serial)
    if(!qFor(id))id='wake_rested'
    for(const k of Object.keys(custom))if(!qFor(k))delete custom[k]
    record('undo');draw()
   }):null),editor)
  return grid
 }
 function decisions(){
  return box('ag-audit',next(),head('How the route works'),hint('The first matching rule wins. Answered, skipped and sensitive questions stay out of the automatic queue. Otherwise try Rested, Energy, Exercise and Meals, then stop.'),
   hint(['open','skipped','missing','withheld'].map(stateLabel).join(' · ')),
   hint('Open awaits an answer. Skipped was passed over. Missing has no recorded value. Withheld was excluded from that visit’s viewer selection.'),
   head('Decision history'),log.slice().reverse().map(e=>h('p',{},e.version+' · '+e.action+' · '+(e.rule??'fallback')+' → '+(e.next??'finish'))),
   h('details',{},h('summary',{},'Inspect local semantic graph'),h('pre',{},JSON.stringify(graphOf(g,state(),log),null,2))))
 }
 function draw(){
  const active=doc.activeElement
  const last=active?.tagName==='BUTTON'&&root.contains(active)?active.textContent:null
  stop()
  note.textContent=''
  bar.replaceChildren(...tabs())
  body.replaceChildren(tag('Example rules (not reviewed), version '+g.version),
   screen==='Graph studio'?edit():screen==='Overview'?overview():screen==='Decisions'?decisions():check())
  if(last){
   const retained=[...root.querySelectorAll('button')].find(b=>b.textContent===last)
   const target=retained??body.querySelector('h3,button')
   if(target?.tagName==='H3')target.tabIndex=-1
   target?.focus({preventScroll:true})
  }
 }
 record('start')
 root.append(box('ag-intro',hint('A short check-in: each answer picks the next question, using example rules. Every question stays available, and the full form has all 18 in order.'),
  row(button('Full 18-question form',fixed,'primary'),button('Fill with sample answers',sample,'quiet'))),
  bar,note,body,tools,
  hint('This draft is temporary. To save a fictional visit, complete all 18 original questions in the full form.'))
 draw()
 return {root,dispose:stop,refresh:draw}
}
