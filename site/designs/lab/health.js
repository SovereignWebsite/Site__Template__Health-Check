
const product='Health check',initialTheme='clay',repository='Site__Template__Health-Check'
const disclaimer='Fictional answers only. No medical advice or diagnosis.'
const parts=['Full wellbeing template','Illustrated questionnaire','Visit history','Selective report preview','Private storage integration']
const concepts=[['Daybreak','Walk through a fictional visit, one chapter at a time.'],['Journal','Explore six earlier visits and a draft side by side.'],['Atlas','Enter through any of five illustrated topics.'],['Reader view','Decide which answers a second person can see.'],['Visit sheet','Scan, edit and print the whole questionnaire.']]
const groups=[...new Set(healthQuestions.map(q=>q.group))]
const qset=g=>healthQuestions.filter(q=>q.group===groups[g])
const stamp=()=>'<div class="tagline"><span class="dot"></span><strong>Fictional demo</strong> / No account needed</div>'
const art=n=>gardenArt(n,theme,'art'+(++unique))
const metrics=['sleep_hours','exercise_days','outdoor_minutes','energy','water_glasses']
const labels=['Sleep','Exercise','Outdoors','Energy','Water']
const question=id=>healthQuestions.find(q=>q.id===id)
const fmt=(q,v)=>v+(q.labels?' / 5':q.unit?' '+q.unit:'')
const answers=healthExample(),visits=Array.from({length:6},(_,i)=>healthExample(6-i))
let chapter=-1,activeMetric=0,visit=6,saved=null,shared=null,marked=new Set(),edited=false
function questionUI(q){
 const v=answers[q.id],row=healthQuestions.indexOf(q),label=q.label
 let input
 if(q.type==='choice'||q.labels){
  const values=q.labels?[1,2,3,4,5]:q.options
  input=`<div class="options">${values.map((option,i)=>B('answer-'+row+'-'+i,esc(option),option===v?'selected':'line','aria-pressed="'+(v===option)+'"')).join('')}</div>${q.labels?'<div class="between hint"><span>'+esc(q.labels.min)+'</span><span>'+esc(q.labels.max)+'</span></div>':''}`
 }else{
  input=`<div class="counter">${B('minus-'+row,'−','line','aria-label="Decrease '+esc(q.unit)+'"'+(v<=q.min?' disabled':''))}<select aria-label="Sample ${esc(q.unit)}" data-number="${row}">${Array.from({length:1+(q.max-q.min)/q.step},(_,idx)=>q.min+q.step*idx).map(n=>'<option value="'+n+'"'+(n===v?' selected':'')+'>'+n.toLocaleString('en-GB')+' '+esc(q.unit)+'</option>').join('')}</select>${B('plus-'+row,'+','line','aria-label="Increase '+esc(q.unit)+'"'+(v>=q.max?' disabled':''))}</div>`
 }
 return `<fieldset class="question"><legend>${esc(label)}</legend>${input}</fieldset>`
}
function guide(){
 if(chapter<0)return `<section class="sunrise card"><div class="welcome stack">${stamp()}<h1>A moment<br>to <em>check in.</em></h1><p>Follow Sam through 18 wellbeing questions. Choose what stays private and what a reader can see.</p><div class="row">${B('begin','Try a sample visit '+ic('arrow'),'main')}${B('review','See summary','flat')}</div><p class="hint">Use fictional answers only. This demo stays in this tab. It offers no medical advice.</p></div><div class="land">${art(0)}</div></section>
 <div class="under between"><div class="row">${ic('lock')}<div><strong>You choose what leaves the visit.</strong><div class="small">Nothing goes to Google or a doctor in this demo.</div></div></div>${B('privacy','How storage works '+ic('arrow'),'line')}</div>`
 if(chapter===5)return summary()
 const g=chapter
 return `<div class="between checktop">${stamp()}${B('review','Review all 18 '+ic('arrow'))}</div><div class="guide"><div class="aside"><div class="land">${art(g+1)}</div><div class="stack pad"><div class="kicker">Chapter 0${g+1} / 05</div><h1>${groups[g]}</h1><p class="small">Sam’s sample answers are filled in. Try changing one.</p><div class="dots">${groups.map((name,i)=>B('chapter-'+i,i+1,i===g?'selected':'line','aria-label="'+name+'" aria-pressed="'+(g===i)+'"')).join('')}</div></div></div>
 <section class="card pad stack">${qset(g).map(questionUI).join('')}<div class="between rule">${B('prev',ic('back')+' Back') }${B('continue',(g===4?'Review visit':'Continue')+ic('arrow'),'main')}</div></section></div>`
}
function privacyText(){
 return `<div class="stack"><p><b>This design demo</b> keeps sample answers in memory until reload. It does not encrypt, upload or send them. A downloaded copy is readable on your device.</p><div class="rule"><h3>How the repository differs</h3></div><p><b>Google visit</b> encrypts 18 answers in the browser. Spreadsheet labels, IDs and timestamps stay readable. The wrapped key and sheet reference live in hidden app data.</p><p><b>Original check</b> encrypts four answers when saved to Google. Alcohol, smoking or vaping, stress and mood are protected. The other 14 remain readable.</p><p><b>Reader report</b> is a separate, readable snapshot. Removing future access cannot recall a copy someone kept.</p></div>`
}
function editGroup(g){
 box(groups[g]+' · Sample',qset(g).map(questionUI).join('')+'<div class="sr dialogstatus" role="status"></div>'+B('done','Done '+ic('tick'),'main'))
}
const answerList=(data,ids=healthQuestions.map(q=>q.id))=>ids.map(id=>{const q=question(id);return `<div class="answerpair"><span>${esc(q.label)}</span><strong>${esc(fmt(q,data[id]))}</strong></div>`}).join('')
function summary(){
 return `<div class="intro"><div>${stamp()}<h1>Sam’s <em>visit</em></h1><p>${saved&&!edited?'Saved in this tab. Reloading clears this example.':'Review the sample answers before saving them in this tab.'}</p></div>${B(saved&&!edited?'report':'save',(saved&&!edited?'Choose what to share':'Save demo visit')+ic('arrow'),'main')}</div>
 <div class="summaryGrid">${groups.map((g,j)=>`<section class="card pad"><div class="between"><h2>${esc(g)}</h2>${B('edit-'+j,'Edit','flat','aria-label="Edit '+esc(g)+'"')}</div>${answerList(answers,qset(j).map(q=>q.id))}</section>`).join('')}<div class="card pad stack"><h2>Keep a copy</h2><p class="small">A download contains all 18 answers in readable form.</p>${B('export','Export sample JSON '+ic('export'),'line')}${B('history','View history','line')}${B('home','Back to start')}</div></div>`
}
function historyView(){
 const q=question(metrics[activeMetric]),series=[...visits,answers],mx=Math.max(...series.map(a=>a[q.id]),1)
 return `<div class="intro"><div>${stamp()}<h1>Sam’s journal</h1><p>Compare six fictional visits with the current draft.</p></div>${B('resume','Open current visit '+ic('arrow'),'main')}</div><div class="historyFrame"><section class="card pad stack"><div class="row metrics">${labels.map((v,j)=>B('metric-'+j,v,j===activeMetric?'selected':'','aria-pressed="'+(j===activeMetric)+'"')).join('')}</div>
 <div class="bars">${series.map((s,i)=>B('visit-'+i,'<strong>'+s[q.id]+'</strong><span class="level-'+Math.round(100*s[q.id]/mx)+'"></span><small>'+(i===6?'Now':'V'+(i+1))+'</small>','bar '+(visit===i?'cur':''),'aria-label="'+(i===6?'Draft':'Visit '+(i+1))+', '+esc(fmt(q,s[q.id]))+'" aria-pressed="'+(visit===i)+'"')).join('')}</div>
 <p class="small">${esc(q.label)} · ${esc(q.unit)}</p></section><section class="card pad stack"><span class="kicker">${visit===6?'Current draft':'Visit 0'+(visit+1)}</span><h2 class="metricVal">${series[visit][q.id]}</h2><div>${esc(q.unit)}</div><p class="small">Sample values only. These entries have no clinical interpretation.</p>${B('inspect','See this entry','line')}</section></div>`
}
function atlas(){
 return `<div class="intro"><div>${stamp()}<h1>Where shall we <em>begin?</em></h1><p>Choose a topic to edit Sam’s answers. Explore in any order.</p></div>${B('review','Review visit '+ic('arrow'),'main')}</div>
 <div class="atlas">${groups.map((g,i)=>B('edit-'+i,'<span class="land">'+art(i+1)+'</span><span class="caption"><strong>'+g+'</strong><small>'+qset(i).length+' questions</small>'+ic('arrow')+'</span>','postcard')).join('')}</div>`
}
function projected(){
 return Object.fromEntries(healthQuestions.filter(q=>marked.has(q.id)).map(q=>[q.id,answers[q.id]]))
}
function split(){
 const ready=shared!==null,selected=ready?shared:projected(),ids=Object.keys(selected)
 return `<div class="intro"><div>${stamp()}<h1>${ready?'A reader’s copy':'What can a reader see?'}</h1><p>${ready?'This snapshot stays fixed, even if you edit the original.':'Choose answers to include in a separate fictional report.'}</p></div>${B('privacy',ic('lock')+' Data handling','line')}</div>
 <div class="split"><section class="card pad stack"><div class="between"><h2>Sam’s visit</h2><small>18 answers</small></div><div class="checklist"${ready?' role="region" aria-label="Sam’s answers" tabindex="0"':''}>${groups.map((g,i)=>`<fieldset><legend>${esc(g)}</legend>${qset(i).map(q=>B('mark-'+q.id,'<span class="check">'+(ids.includes(q.id)?'✓':'')+'</span><span>'+esc(q.label)+'<small>'+esc(fmt(q,answers[q.id]))+'</small></span>','checkrow','aria-pressed="'+ids.includes(q.id)+'"'+(ready?' disabled':''))).join('')}</fieldset>`).join('')}</div></section>
 <section class="paperCopy pad stack"><div class="between"><div class="kicker">${ready?'Reader access on':'Reader preview'}</div><strong>${ids.length} / 18</strong></div><h2>${ready?'Simulated report':ids.length?'Selected answers':'Nothing selected'}</h2>
 ${ids.length?answerList(selected,ids):'<p>The reader starts with no access. Tick an answer to preview the copy.</p>'}
 <p class="small">${18-ids.length} answers excluded. No message or link is sent.</p>
 ${ready?B('revoke','Remove reader access','line'):B('previewshare','Review report '+ic('arrow'),'main',ids.length?'':'disabled')}
 ${ready?B('read','Open as reader','line'):B('samplepair','Select two examples','flat')}</section></div>`
}
function sheet(){
 return `<div class="sheet"><div class="between">${stamp()}${B('print',ic('doc')+' Print sample','line')}</div><div class="intro"><div><h1>Wellbeing record</h1><p>Sam · 18 fictional answers · No clinical advice</p></div>${B('review','Review &amp; save '+ic('arrow'),'main')}</div><div class="sheetgrid">${groups.map((g,i)=>`<section><div class="between"><h2>0${i+1} / ${esc(g)}</h2>${B('edit-'+i,'Edit','flat','aria-label="Edit '+esc(g)+'"')}</div>${answerList(answers,qset(i).map(q=>q.id))}</section>`).join('')}</div></div>`
}
function view(i){return [guide,historyView,atlas,split,sheet][i]()+`<div class="tools between noprint"><span class="hint">${saved?(edited?'Edited since save':'Saved in memory'):'Sample visit'} · ${shared?'Reader access on':'No reader access'}</span><div class="row">${B('home','Start') }${B('history',ic('history')+' Journal')}${B('report','Reader view') }${B('reset',ic('reset')+' Reset')}</div></div>`}
function devInfo(){
 const p=gh+repository+'/blob/02e9c299a3a6edea199863d12cba8567b8295d02/site/'
 return `<div class="stack rule"><h3>Adapt the 18 questions</h3><p class="small">Change prompts, ranges and options in the schema. Keep the sample generator and validation in step. Review permissions and recovery separately before connecting a storage provider.</p><div class="row">${link(p+'data/questions.json','Question schema')} · ${link(p+'js/visit.mjs','Visit flow')} · ${link(p+'privacy/index.html','Privacy model')}</div><h3>Inspect the local example</h3><pre>${esc(JSON.stringify(healthQuestions[0],null,2))}</pre></div>`
}
document.addEventListener('change',e=>{if(e.target.dataset.number!==undefined)act('number-'+e.target.dataset.number,e.target)})
function act(a,el){
 function go(i,c=chapter,msg=''){design=i;chapter=c;if(modal.open)closeBox();draw('#main',msg);window.scrollTo(0,0)}
 if(a==='home')return go(0,-1)
 if(a==='begin')return go(0,0)
 if(a==='resume')return go(0,chapter>=0&&chapter<5?chapter:0)
 if(a==='history'){visit=6;return go(1)}
 if(a==='report')return go(3)
 if(a==='review')return go(0,5)
 if(a==='prev'||a==='continue')return go(0,chapter+(a==='prev'?-1:1))
 if(a.startsWith('chapter-'))return go(0,+a.slice(8))
 if(a.startsWith('edit-'))return editGroup(+a.slice(5))
 if(a==='done'){const ref=lastFocus?.dataset?.act;closeBox();draw(ref?'[data-act="'+ref+'"]':'#main','Draft updated');return}
 if(a==='privacy')return box('Where do answers go?',privacyText())
 if(a==='print')return window.print()
 if(a==='save'){
  if(healthValidate(answers).length)return box('Check the sample','A value is outside its range.')
  saved={...answers};edited=false;draw('#main','Fictional visit saved in memory')
  return box('Visit saved in this tab',`<p>18 sample answers are in memory. Reloading clears them. No account was used.</p>${B('report','Choose what to share '+ic('arrow'),'main')}${B('close','Keep reviewing','line')}`)
 }
 if(a==='export')return download('fictional-visit.json',JSON.stringify({fictional:true,answers},null,2),'application/json')
 if(a==='inspect')return box(visit===6?'Current draft':'Visit '+(visit+1),answerList(visit===6?answers:visits[visit]))
 if(a==='previewshare'&&marked.size){
  const preview=projected()
  return box('Review the readable copy',`<p>The fictional reader can see exactly these answers. No email or data will leave this page.</p>${answerList(preview,Object.keys(preview))}<p class="small">Removing access later cannot recall a copy already kept.</p><div class="between">${B('close','Cancel','line')}${B('grant','Simulate access','main')}</div>`)
 }
 if(a==='grant'&&marked.size){shared=Object.freeze(projected());return go(3,chapter,'Simulated access on')}
 if(a==='read'&&shared){box('Reader · Fictional snapshot',answerList(shared,Object.keys(shared))+'<p class="small">End of simulated report. No other answers are in this copy.</p>');modal.className='reader';return}
 if(a==='revoke'){shared=null;marked.clear();go(3,chapter,'Access removed');return box('Reader access removed','<p>The simulated reader can no longer open this report. A copy already kept would remain outside the sender’s control.</p>')}
 if(a==='reset')return box('Restart this demo?',`<p>Return to the fictional sample and clear the local reader preview. Downloaded copies stay on your device.</p><div class="between">${B('close','Cancel','line')}${B('restart','Restart demo','main')}</div>`)
 if(a==='restart'){Object.assign(answers,healthExample());shared=saved=null;edited=false;marked.clear();activeMetric=0;visit=6;return go(0,-1,'Demo reset')}
 if(a.startsWith('metric-'))activeMetric=+a.slice(7)
 if(a.startsWith('visit-'))visit=+a.slice(6)
 if(a==='samplepair')marked=new Set(['sleep_hours','energy'])
 if(a.startsWith('mark-')&&!shared){const id=a.slice(5);if(marked.has(id))marked.delete(id);else marked.add(id)}
 const selector=a.startsWith('number-')?'[data-number="'+a.slice(7)+'"]':'[data-act="'+a+'"]' 
 let feedback=''
 if(/^(plus|minus|answer|number)-/.test(a)){
  const [op,index,k]=a.split('-'),q=healthQuestions[+index]
  const v=op==='number'?Number(el.value):op==='answer'?(q.labels?+k+1:q.options[k]):Math.max(q.min,Math.min(q.max,answers[q.id]+q.step*(op==='plus'?1:-1)))
  answers[q.id]=v;edited=true;feedback=fmt(q,v)
  if(modal.open){
   const y=modal.scrollTop
   editGroup(groups.indexOf(q.group));modal.scrollTop=y;let current=modal.querySelector(selector);if(current?.disabled)current=current.closest('.counter').querySelector('button:not(:disabled)');current?.focus({preventScroll:true});modal.querySelector('.dialogstatus').textContent=feedback
   draw('',feedback);return
  }
 }
 const scroll=$('.checklist')?.scrollTop
 draw(selector,feedback||(a.startsWith('mark-')?marked.size+' selected':''))
 if(scroll!==undefined&&$('.checklist'))$('.checklist').scrollTop=scroll
 if(a==='samplepair')$('.paperCopy')?.scrollIntoView({block:'nearest'})
}

