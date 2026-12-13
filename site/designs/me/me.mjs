import {Q,topics,regions,by,name,visits,build,rules,decide,projection} from './graph.mjs'
import {paint} from './body.mjs'
const $=s=>document.querySelector(s)
const main=$('main'),params=new URLSearchParams(location.search)
let events=[],id='wake_rested',mode=['mini','full'].includes(params.get('size'))?params.get('size'):'split'
let tab=['map','rules','guide'].includes(params.get('tab'))?params.get('tab'):'visit'
let yaw=-.22,observer,policy=rules,selected=new Set(),model,tip=''
const group=i=>Q.filter(q=>q.section===topics[i])
const index=()=>topics.indexOf(by(id).section)
const b=(key,label,on=false,cls='')=>`<button class="${cls}" data-do="${key}" ${on?'aria-pressed="true"':''}>${label}</button>`
function fmt(q,v){
 if(v===undefined)return 'Open'
 if(v===null)return 'Skipped'
 if(q.type==='boolean')return v?'Yes':'No'
 if(q.options)return q.options.find(o=>o.value===v).label
 return v+(q.type==='scale'?' / 5':' '+q.unit)
}
const value=k=>fmt(by(k),model.state[k])
const summary=()=>Object.values(model.state).filter(v=>v!=null).length
function timeline(q){
 const values=visits.map(v=>v.answers[q.id]).concat({state:'draft',value:model.state[q.id]})
 return `<div class="history">${values.map((a,i)=>`<div><small>${i===4?'Now':'Visit '+(i+1)}</small><strong>${a.state==='value'||i===4?fmt(q,a.value):a.state}</strong></div>`).join('')}</div>`
}
function figure(){
 return `<section class="scene"><div class="top"><strong>Sam · Draft</strong><span>${summary()} answered</span></div>
 <div class="field"><canvas aria-hidden="true"></canvas>${topics.map((t,i)=>{
  const qs=group(i),filled=qs.filter(q=>model.state[q.id]!=null)
  return b('zone'+i,`${t}<small>${i===index()&&mode!=='mini'?name(id)+' · '+value(id):filled.length+' / '+qs.length}</small>`,i===index(),'pin p'+i)
 }).join('')}</div>
 <div class="top">${b('left','↶ Turn')}${b('right','Turn ↷')}</div></section>`
}
const items=qs=>qs.map(q=>b('q:'+q.id,name(q.id)+' · '+value(q.id),q.id===id)).join('')
function control(q){
 const v=model.state[id]
 if(q.type==='boolean'||q.options||q.type==='scale'){
  const list=q.options??(q.type==='boolean'?[{label:'Yes',value:true},{label:'No',value:false}]:[1,2,3,4,5].map(value=>({label:value,value})))
  return `<div class="options">${list.map(o=>b('set:'+o.value,o.label,v===o.value)).join('')}</div>${q.labels?`<div class="top"><small>${q.labels.min}</small><small>${q.labels.max}</small></div>`:''}`
 }
 return `<form><label for="num">${q.unit} · ${q.min} to ${q.max}</label><div class="row"><input type="number" inputmode="decimal" required id="num" min="${q.min}" max="${q.max}" step="${q.step}" value="${v??''}"><button class="primary">Apply</button></div></form>`
}
function route(){
 const {next,why,rule}=model.route
 return `<div class="route" aria-live="polite"><small>${rule?'Rule '+rule.toUpperCase():'Short route'}</small><h3>${next?'Next · '+name(next):'Review your check-in'}</h3><p>${why}</p>${rule?`<p><strong>${explain(policy.find(r=>r.id===rule))}</strong></p>`:''}
 <div class="row">${b(next?'q:'+next:'map',next?'Continue →':'Review graph →',false,'primary')}${b('rules','Why this?')}</div></div>`
}
function visit(){
 const q=by(id)
 return `<div class="top tools"><div class="row">${['mini','split','full'].map((s,i)=>b('size:'+s,['Small','Side by side','Large'][i],mode===s)).join('')}</div>${b('undo','↶ Undo')}</div>
 <div class="pair ${mode}">${figure()}<article>
 <small>${q.section} / ${name(id)} ${q.confidential?'· Optional, sensitive':''}</small>
 <h1>${q.text}</h1>${control(q)}
 <div class="top"><span>${value(id)}</span>${b('skip','Skip this')}</div>
 ${timeline(q)}${id in model.state||model.route.next!==id?route():`<p class="hint">Choose an answer to reveal the next question. Try changing it and watch the route update.</p>`}
 </article></div>
 <section class="below"><small>${regions[index()]} marker · ${q.section}</small><div class="row">${items(group(index()))}</div>
 <p>Tap the figure or a topic to choose a question. Positions are navigation shortcuts only. The colours show selection and answered topics.</p></section>`
}
const explain=r=>r.when.map(w=>name(w.id)+(w.op==='changed'?' changed since last visit':' '+w.op+' '+fmt(by(w.id),w.value))).join(' and ')
function trace(r){
 return `<div class="trace ${model.route.rule===r.id?'live':''}"><small>${r.id.toUpperCase()} ${model.route.rule===r.id?'· Next':''}</small><div>${r.when.map(w=>b('q:'+w.id,explain({when:[w]}))).join(' + ')}</div><strong>→</strong>${b('q:'+r.to,name(r.to))}</div>`
}
function diagram(){
 const x=[110,380,650],y=72
 const nodes=[[regions[index()],by(id).section],[name(id),value(id)],[model.route.rule?.toUpperCase()||'Fallback',name(model.route.next)||'Review']]
 const boxes=nodes.map(([title,line],i)=>`<g transform="translate(${x[i]} ${y})"><rect x="-105" y="-46" width="210" height="92" rx="18" fill="${i===1?'#b9f6e7':'#1c385c'}"/><g fill="${i===1?'#0f3242':'white'}"><text y="-6">${title}</text><text font-size="15" y="20">${line}</text></g></g>`).join('')
 return `<div class="diagram"><small>Topic marker · focused answer · next step from all answers</small><svg role="img" aria-label="Topic, selected answer and next suggestion" viewBox="0 0 760 145" text-anchor="middle" font-size="19" font-weight="550">
 <path stroke="#8ab9de" stroke-width="2" fill="none" d="M215 72h60m-12 -8 10 8-10 8M485 72h60m-12 -8 10 8-10 8"/>${boxes}</svg>
 <p>${model.route.rule?explain(policy.find(r=>r.id===model.route.rule))+' → '+name(model.route.next):model.route.why}</p></div>`
}
function map(){
 const {graph}=model
 return `<h1>The answer graph</h1><p>${graph.nodes.length} nodes · ${graph.edges.length} links · four sample visits and your draft. Choose a question to trace its connections.</p>
 ${diagram()}<section class="network">${topics.map((t,i)=>`<div class="lane">${b('zone'+i,regions[i]+'<small>'+t+'</small>',index()===i)}<div class="row">${group(i).map(q=>b('focus:'+q.id,name(q.id)+'<small>'+value(q.id)+'</small>',q.id===id)).join('')}</div></div>`).join('')}</section>
 <article><small>${by(id).section} → ${name(id)}</small><h2>${by(id).text}</h2>${timeline(by(id))}
 <div class="row">${b('q:'+id,'Edit answer',false,'primary')}${b('select',selected.has(id)?'Remove from preview':'Include in preview',selected.has(id))}</div>
 <h3>Connected rules</h3>${policy.filter(r=>r.to===id||r.when.some(w=>w.id===id)).map(trace).join('')||'Optional question. No active routing links.'}</article>
 <section class="below"><h2>What can the viewer see?</h2><p>Only questions you explicitly include here. No event log or rules cross the boundary. This preview stays in the page.</p>
 ${selected.size?`<pre>${safe(projection(model.state,[...selected]))}</pre>`:'No questions selected.'}
 <h2>Answer history</h2>${events.map((e,i)=>`<p>${i+1}. ${name(e.id)} · ${fmt(by(e.id),e.value)} → ${name(build(events.slice(0,i+1),policy).route.next)||'Review'}</p>`).join('')||'No edits yet.'}
 <details><summary>Inspect the full local graph JSON</summary><pre>${safe(graph)}</pre></details></section>`
}
const safe=x=>JSON.stringify(x,null,2).replaceAll('&','&amp;').replaceAll('<','&lt;')
function ruleView(){
 return `<h1>If this, then what?</h1><p>First matching rule wins. Answered, skipped and sensitive questions stay out of the queue. You can still open any topic yourself.</p>${route()}
 <article><small>Rule workshop · fictional exercise</small><h2>Try a different follow-up</h2>
 <form id="builder"><label>If Sam wakes rested
 <select id="cond"><option value="false">No</option><option value="true">Yes</option></select></label>
 <label>Then ask about
 <select id="target">${Q.filter(q=>!q.confidential&&q.id!=='wake_rested').map(q=>`<option value="${q.id}">${name(q.id)}</option>`).join('')}</select></label>
 <div class="row"><button class="primary">Try rule first</button>${b('restore','Restore rules')}</div></form>
 <p role="status">${tip}</p><p>Changing the policy replays this draft. It keeps your answers, including any that leave the suggested path.</p></article>
 <h2>Decision order</h2>${policy.map(trace).join('')}<p>Fallback order · Rested → Energy → Exercise → Meals → Review. Rules guide the conversation and never diagnose.</p>`
}
function guide(){
 return `<h1>How Digital Me listens</h1><p>One question can lead to several conversations. The current draft and previous visits decide which link to follow.</p>
 <article><small>01 / Try both paths</small><h2>Start with a morning</h2><p>Answer No to waking rested, then rate sleep quality 2. The draft now offers caffeine. Change No to Yes to see the two-answer rule switch off. Earlier edits stay visible.</p>
 <div class="row">${b('example','Load that example',false,'primary')}${b('visit','Back to draft')}</div><p>Loading the sample replaces this fictional draft and resets the rules.</p></article>
 <article><small>02 / Taxonomy</small><h2>Five topics, eighteen questions</h2><p>Tap a marker to explore the questions grouped there. The head represents sleep. It does not imply anything about brain health. Small keeps the form central. Large turns the portrait into a topic picker.</p>${topics.map((t,i)=>b('zone'+i,regions[i]+' → '+t)).join(' ')}</article>
 <article><small>03 / Ontology</small><h2>What a connection means</h2><p>A topic groups questions. A question measures a concept. Each answer is an observation in one visit. An edit supersedes an observation and records an event. Rules read observations and offer another question.</p>
 <p>Open means unanswered. Skipped stays off the short route. A zero or a No is a real answer. The separate viewer only gets the selected fields, where an empty value becomes missing.</p>
 ${b('map','Explore the graph →',false,'primary')}</article>
 <article><small>04 / Authoring</small><h2>Make the next decision testable</h2><p>Ask one thing at a time. Give a time window, meaningful options and a way to skip. Compare “Do you usually wake feeling rested?” with “In the past seven mornings, how often did you wake feeling rested?” A changed meaning needs a new question ID and a new baseline.</p><p>These routes are design hypotheses. A specialist should review the wording, alternatives and stopping conditions before use. All decisions here run locally with named rules.</p>${b('rules','Open rule workshop')}</article>`
}
function draw(){
 const cv=$('canvas')
 if(cv)paint(cv,index(),topics.map((_,i)=>group(i).some(q=>model.state[q.id]!=null)),yaw)
}
function render(){
 observer?.disconnect()
 model=build(events,policy)
 document.querySelectorAll('nav button').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.tab===tab)))
 main.innerHTML=({visit,map,rules:ruleView,guide})[tab]()
 if($('canvas')){
  const cv=$('canvas')
  observer=new ResizeObserver(draw);observer.observe(cv)
  let x,origin
  cv.onpointerdown=e=>{origin=x=e.clientX;cv.setPointerCapture(e.pointerId)}
  cv.onpointermove=e=>{if(cv.hasPointerCapture(e.pointerId)){yaw+=(e.clientX-x)/75;x=e.clientX;draw()}}
  cv.onclick=e=>{
   if(Math.abs(e.clientX-origin)>5)return
   const f=e.offsetY/cv.clientHeight
   const i=f<.21?0:f>.61?1:Math.abs(e.offsetX/cv.clientWidth-.5)>.23?3:f<.35?4:2
   act('zone'+i)
  }
 }
}
function act(k){
 const prev=tab
 if(['guide','map','visit','rules'].includes(k))tab=k
 if(k.startsWith('size:'))mode=k.slice(5)
 if(k==='left'||k==='right'){yaw+=k==='left'?-.5:.5;return draw()}
 if(k.startsWith('zone')){
  const qs=group(Number(k.slice(4)))
  id=(qs.find(q=>!(q.id in model.state)&&!q.confidential)??qs[0]).id
  tab='visit'
 }
 if(k.startsWith('q:')){id=k.slice(2);tab='visit'}
 if(k.startsWith('focus:'))id=k.slice(6)
 if(k==='select'){if(selected.has(id))selected.delete(id);else selected.add(id)}
 if(k==='example'){
  events=[{id:'wake_rested',value:false},{id:'sleep_quality',value:2}]
  id='sleep_quality';policy=rules;tip='';selected.clear();tab='visit'
 }
 if(k==='undo'&&events.length){id=events.pop().id;if(!events.some(e=>e.id===id))selected.delete(id)}
 if(k==='restore'){policy=rules;tip='Default rules restored.'}
 if(k==='skip'||k.startsWith('set:')){
  const raw=k.slice(4),q=by(id)
  const value=k==='skip'?null:q.options?raw:q.type==='boolean'?raw==='true':Number(raw)
  events.push({id,value})
 }
 render()
 if(tab!==prev)window.scrollTo(0,0)
 if(k.startsWith('focus:'))$('main article').scrollIntoView({block:'nearest'})
 const focus=[...document.querySelectorAll('[data-do]')].find(el=>el.dataset.do===k)
 if(k.startsWith('q:')||k.startsWith('zone')){
  const h=$('article h1');h.tabIndex=-1;h.focus({preventScroll:true})
  if(h.getBoundingClientRect().top>innerHeight-175)h.scrollIntoView({block:'center'})
 }else focus?.focus({preventScroll:true})
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('button')
 if(btn?.dataset.tab)act(btn.dataset.tab)
 if(btn?.dataset.do){e.preventDefault();act(btn.dataset.do)}
})
main.onsubmit=e=>{
 e.preventDefault()
 if(e.target.id==='builder'){
  const to=$('#target').value,v=$('#cond').value==='true'
  policy=[{id:'trial',when:[{id:'wake_rested',op:'=',value:v}],to,why:'Your temporary rule takes priority.'},...rules]
  tip='Trial active · '+explain(policy[0])+' → '+name(to)
  render()
 }else act('set:'+$('#num').value)
}
render()
