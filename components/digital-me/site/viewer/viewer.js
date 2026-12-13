import {paint,esc} from './elements.js'
import {makeStage,regions} from './stage.js'
import {validate,format,titleFor,sectionList} from './projection.js'
import {historyView} from './history.js'
import {themes,palette,colourSections} from './palettes.js'
import {icon,mark} from './icons.js'
import css from './viewer.css'

const modes={human:['body','Human'],hologram:['holo','Hologram'],graph:['graph','Living graph'],timeline:['timeline','Timeline'],observatory:['planet','Observatory']}
const symbols={'Body map':'body',Sleep:'moon',Activity:'activity','Food and drink':'food',Habits:'habit',Wellbeing:'wellbeing'}
const button=(id,symbol,label,extra='')=>'<button class="tool" data-action="'+esc(id)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" '+extra+'>'+icon(symbol)+'</button>'
const pad=n=>String(n).padStart(2,'0')
const att=key=>' data-'+key
const instances=new WeakMap()

// Only the standalone host supplies demos. A customer mount can neither edit
// the snapshot nor switch into simulation mode.
export function create(root,projection,demos=null) {
  if(!(root instanceof HTMLElement)) throw new TypeError('Digital Me needs a host element')
  instances.get(root)?.()
  let data=validate(projection,{demo:!!demos})
  const mount=document.createElement('div')
  mount.className='dm-mount'
  if(globalThis.self!==globalThis.top) mount.style.setProperty('--dm-height','640px')
  const dom=mount.attachShadow({mode:'open'})
  const sheet=new CSSStyleSheet()
  sheet.replaceSync(css)
  dom.adoptedStyleSheets=[sheet]
  const wrap=document.createElement('div')
  wrap.className='wrap'
  dom.append(wrap)
  root.append(mount)
  const $=s=>dom.querySelector(s)
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let theme=Object.hasOwn(themes,root.dataset.dmTheme)?root.dataset.dmTheme:'Midnight', mode='human', visit=data.visits.length-1, question=0, compare='previous'
  let sample=demos?Object.keys(demos)[0]:'', motion=false, size=['Compact','Focus'].includes(root.dataset.dmSize)?root.dataset.dmSize:'Full', stage, disposed=false
  let historyCleanup, timer, settingsButton, sections, lastChoice={}, first=true
  let snapshot,draft=false, editFrame=0
  // A flat mode cannot fill Focus. Remember it, say so, and bring it back on leaving Focus.
  let restoreMode=null
  const hostSignal=new AbortController()
  const listen=(el,name,fn)=>el.addEventListener(name,fn,{signal:hostSignal.signal})
  const baseIndex=()=>compare==='previous'?visit-1:compare==='none'?-1:Number(compare)===visit?-1:Number(compare)
  const query=()=>data.questions[question]
  const current=()=>data.visits[visit]
  const demoBody=()=>!!regions[query().id]
  const isFlat=()=>['timeline','text'].includes(mode)
  const nav=Object.entries(modes).map(([id,[symbol,name]])=>'<button data-mode="'+esc(id)+'" title="'+esc(name)+'">'+icon(symbol)+'<span>'+esc(name)+'</span></button>').join('')
  paint(wrap,`<div class="shell">
    <div class="toolbar">
      <div class="wordmark">${mark}<h1>Digital Me</h1>${demos?'<button class="mini-sample" data-action="studio">Fictional demo</button>':''}</div>
      <nav aria-label="Presentation" class="modes">${nav}</nav>
      <div class="actions">
        <button data-mode="text" title="Text view" aria-label="Text view" class="tool">${icon('text')}</button>
        ${button('help','help','How to use Digital Me')}${button('studio','studio','Display and examples')}
      </div>
    </div>
    <div class="layout">
      <aside class="rail" aria-label="Dimensions">
        <div class="railtop"><span class="eyebrow">Dimensions</span><span id="total"></span></div>
        <div id="topics"></div>
        <div class="source">${demos?'<button data-action="studio" class="sample">'+icon('holo')+'<span><small>Fictional data</small><strong id="sample"></strong></span>'+icon('down')+'</button>':'<span>Selected answers</span>'}</div>
      </aside>
      <section class="stage" aria-label="Visualisation">
        <div id="world"></div>
        <div class="viewhead"><span class="eyebrow" id="viewlabel"></span><div>${button('vr','vr','Enter immersive VR','hidden')}${button('wide','expand','Expand visualisation')}</div></div>
        <div class="viewbottom">
          <div class="tools">
            ${button('rotate','rotate','Turn to the opposite side')}${button('minus','minus','Zoom out')}${button('plus','plus','Zoom in')}${button('focus','focus','Zoom to selection')}${button('reset','reset','Reset camera')}
          </div>
          <span class="hint"></span>
        </div>
        <div id="flat" hidden></div>
      </section>
      <aside class="details" aria-label="Selected answer"></aside>
      <section id="transport" aria-label="Visit controls"></section>
    </div>
    <div class="bottom"><span>${demos?'Fictional self-reports':'Selected self-reports'} · For reflection only</span><span id="status" aria-live="polite" role="status"></span><button data-action="help">How to explore ${icon('help')}</button></div>
    <dialog aria-labelledby="dt"><div class="dialogbox"></div></dialog>
  </div>`)
  const shell=$('.shell'),world=$('#world'),flat=$('#flat'),popup=$('dialog')
  const announce=m=>{if(!disposed)$('#status').textContent=m}
  const options=(values,selected)=>values.map(([v,name])=>'<option value="'+esc(v)+'"'+(String(v)===String(selected)?' selected':'')+'>'+esc(name)+'</option>').join('')
  function pickSection(i) {
    question=lastChoice[i]??data.questions.findIndex(q=>q.section===sections[i].name)
    render()
  }
  function pick(a) {
    if(disposed)return
    if(a.question!=null){question=a.question;render()}else pickSection(a.section)
  }
  function pickVisit(i) {
    visit=Math.min(data.visits.length-1,Math.max(0,Number(i)))
    render()
  }
  function stop() {clearInterval(timer);timer=null}
  const modeName=m=>m==='text'?'Text view':modes[m][1]
  // One path for every layout change, so question, visit, mode and focus survive it.
  function setSize(next){
    if(next===size){render();return}
    const leaving=size==='Focus'
    let note=''
    size=next
    if(size==='Focus'&&isFlat()){restoreMode=mode;mode='human';note='Focus shows the figure. '+modeName(restoreMode)+' returns when you leave Focus.'}
    else if(leaving&&restoreMode){mode=restoreMode;restoreMode=null;note=modeName(mode)+' is back.'}
    render()
    if(note)announce(note)
  }
  function autoplay() {
    if(timer){stop();render();return}
    if(visit===data.visits.length-1)visit=0
    timer=setInterval(()=>{
      if(visit>=data.visits.length-2)stop()
      pickVisit(visit+1)
    },1500)
    render()
  }
  function menu(type){
    stop()
    refreshTransport()
    settingsButton=dom.activeElement
    const list=(key,values,current,inner=esc)=>'<div class="choice">'+values.map(v=>'<button data-'+key+'="'+esc(v)+'" aria-pressed="'+(v===current)+'">'+inner(v)+'</button>').join('')+'</div>'
    let content
    if(type==='studio')content=`
      <h2 id="dt">Display${demos?' & examples':''}</h2>
      ${demos?`<h3>Fictional dataset</h3>${list('sample',Object.keys(demos),sample)}
      <p>Body journal adds six direct reports to the example. Health Check uses the standard questionnaire. Switching examples clears edits.</p>`:''}
      <h3>Colour theme</h3>${list('theme',Object.keys(themes),theme,v=>'<i></i>'+esc(v))}
      <h3>Layout</h3>${list('size',['Full','Compact','Focus'],size)}
      <h3>Ambient motion</h3>${list('motion',['Still','Animate'],motion?'Animate':'Still')}
      <p>All controls work in either setting. You can also read the answers in Text view.</p>
      ${demos?'<button class="outline" data-action="restore">Restore the fictional example</button>':''}`
    else if(type==='notes'){
      const note=visit===3&&query().id==='left_arm'?'No answer was recorded for the left arm at this visit. Would you like to leave it blank?':visit===0?'Which daily activities would you like to discuss at the next visit?':'What was happening on the days you chose these ratings? Which change would you like to discuss?'
      content=`<h2 id="dt">Visit discussion</h2><h3>Fictional journal · ${esc(current().label)}</h3>
      <p>${esc(query().text)}</p><p><strong>${esc(format(query(),current().answers[query().id]))}</strong></p>
      <h3>Example clinician question</h3><p>${esc(note)}</p>
      <p>This fictional discussion prompt is separate from the reported answers. No clinician has reviewed this example. This viewer neither generates nor stores advice.</p>`
    }
    else content=`<h2 id="dt">Explore your reports</h2>
      <h3>One selection, five views</h3><p>Choose a dimension and a question. Switch views or select an earlier visit to follow the same answer. Use Compare with to pin a visit.</p>
      <h3>Move in 3D</h3><p>Drag or use arrows to turn. Pinch, scroll or use + and − to zoom. Pan with two fingers or Shift and arrows. Home resets the camera. Tap a point to select it. A headset button appears where immersive VR is available.</p>
      <h3>Reading the marks</h3><p>A solid point is a response. A ring marks a missing response on the graph, a broken ring marks a withheld one. Connections show grouping only. The amount of a topic ring filled shows how many answers are present.</p>
      ${demos?'<h3>Body journal</h3><p>The body map is an extra fictional example. Left and right belong to the figure. A halo shows the reported intensity at a chosen location. A hollow pin is zero. A dashed pin has no displayed value. Use the selector for the back. The figure never changes anatomy.</p><p>Edit a fictional report or add a blank visit. Edits stay in this window and disappear on reload.</p>':''}
      <p>Visits appear at equal distances in the supplied order. Only the fictional Body journal adds example intervals from the start. No dates, diagnoses, scores or recommendations are inferred. Missing means unanswered. Withheld means left out by choice.</p>`
    paint($('.dialogbox'),button('close','close','Close')+content)
    for (const dot of popup.querySelectorAll('button[data-theme] i')){
      const swatch=themes[dot.parentElement.dataset.theme]
      dot.style.background=swatch[0];dot.style.color=swatch[4]
    }
    if(!popup.open)popup.showModal()
  }
  function setSample(value){
    sample=value;data=validate(demos[value],{demo:true});visit=data.visits.length-1;question=0
    lastChoice={};compare='previous';snapshot=null;draft=false
    render();popup.close()
  }
  function drawTopics(index){
    $('#total').textContent=pad(sections.length)
    paint($('#topics'),sections.map((s,i)=>`<button data-section="${i}" aria-pressed="${i===index}">
      ${icon(symbols[s.name])}<span>${esc(s.name)}</span>${icon('arrow')}</button>`).join(''))
    dom.querySelectorAll('[data-section]').forEach((el,i)=>el.style.setProperty('--topic',sections[i].color))
    if(demos){$('#sample').textContent=sample;$('.mini-sample').title=sample}
  }
  function graph(q){
    const a=data.visits.length
    const start=Math.max(0,Math.min(visit-5,a-10))
    return '<div class="sparks">'+data.visits.slice(start,start+10).map((v,i)=>{
      i+=start
      const b=v.answers[q.id]
      const n=b.state==='value'&&typeof b.value==='number'
      const h=n?(b.value-q.min)/(q.max-q.min):.5
      return `<button data-visit="${i}" aria-label="${esc(v.label)}, ${esc(format(q,b))}" title="${esc(v.label)} · ${esc(format(q,b))}" aria-pressed="${visit===i}" class="${esc(b.state)}${baseIndex()===i?' ref':''}"><span data-fill="${Math.max(3,h*100)}"></span><small>${i+1}</small></button>`
    }).join('')+'</div>'
  }
  // The selected topic's questions beside their observations at this visit. Each row
  // keeps the question and the observation apart; a row selects that question.
  function topicList(q,v){
    const rows=data.questions.flatMap((k,i)=>k.section===q.section?['<button data-topicq="'+i+'" aria-pressed="'+(i===question)+'"><span>'+esc(titleFor(k))+'</span><b>'+esc(format(k,v.answers[k.id]))+'</b></button>']:[])
    return rows.length<2?'':'<div class="topic-list" role="group" aria-label="'+esc(q.section)+' questions and observations"><div class="tl-head"><span>Question</span><span>Observation</span></div>'+rows.join('')+'</div>'
  }
  function editor(q,a){
    let field
    if(q.type==='number'||q.type==='scale'){
      const value=a.state==='value'?a.value:q.min
      field=`<div class="range"><input id="modify" aria-label="Fictional ${esc(titleFor(q))}" type="range" value="${esc(value)}" min="${esc(q.min)}" max="${esc(q.max)}" step="${esc(q.step)}"><div><span>${esc(q.min)}</span><span>${esc(q.max)}</span></div></div>`
    }else{
      const opts=q.type==='choice'?q.options:[{value:true,label:'Yes'},{value:false,label:'No'}]
      field='<select id="modify" aria-label="Fictional answer">'+options([['','Choose a value'],...opts.map(o=>[o.value,o.label])],a.value??'')+'</select>'
    }
    return `<div class="edit"><strong>Fictional report</strong>${field}<div class="states">${q.type==='number'||q.type==='scale'?'<button data-action="minimum">Set '+esc(q.min)+'</button>':''}<button data-state="missing">Missing</button><button data-state="withheld">Withheld</button></div><div class="states"><button data-action="cancel">Cancel</button><button class="save" data-action="save">Done</button></div></div>`
  }
  function answerValue(q,ans){
    if(ans.state!=='value'||typeof ans.value!=='number')return '<strong class="words">'+esc(format(q,ans))+'</strong>'
    return '<strong>'+esc(ans.value)+'</strong><span>'+esc(q.type==='scale'?'/ '+q.max:q.unit)+'</span>'
  }
  function drawDetails(){
    const q=query(), v=current(), a=v.answers[q.id], b=baseIndex(), ref=data.visits[b]
    const metric=a.state==='value'&&typeof a.value==='number'
    const diff=ref&&ref.answers[q.id].state==='value'&&metric?+(a.value-ref.answers[q.id].value).toFixed(4):null
    const choices=data.questions.flatMap((k,i)=>k.section===q.section?[[i,titleFor(k)]]:[])
    paint($('.details'),`
    <div class="panel">
       <div class="panel-head"><span class="eyebrow">${esc(q.section)}</span><span>${esc(v.label)}</span></div>
       <div class="select-question"><select aria-label="Choose question" id="question">${options(choices,question)}</select>${icon('down')}</div>
       <p class="prompt">${esc(q.text)}</p>
       <div class="reading">${answerValue(q,a)}</div>
       ${size==='Compact'?'':topicList(q,v)}
       ${ref?`<div class="versus"><span>${esc(ref.label)} · ${esc(format(q,ref.answers[q.id]))}</span>${diff!==null?'<b>'+(diff>0?'+':'')+esc(diff)+'</b>':''}</div>`:''}
       ${draft?editor(q,a):`<div class="trend"><div class="tr-head"><span>Visit history</span><button data-mode="timeline" title="See timeline" aria-label="See timeline">${icon('timeline')}</button></div>${graph(q)}</div>
       ${demos?'<button class="edit-open" data-action="edit">'+icon('edit')+'Edit example</button><button class="discussion" data-action="notes">Visit discussion '+icon('arrow')+'</button>':''}`}
    </div>`)
    $('.panel').style.setProperty('--highlight',demoBody()?'var(--warm)':'var(--accent)')
    for(const fill of dom.querySelectorAll('[data-fill]'))fill.style.height=fill.dataset.fill+'%'
  }
  function editStart(){
    snapshot={data,visit,question,compare};draft=true
  }
  function edit(state,value){
    if(!draft||!demos)return
    const next=structuredClone(data)
    const q=query()
    next.visits[visit].answers[q.id]=state==='value'?{state,value}:{state}
    try{data=validate(next,{demo:true})}catch{announce('Keep at least one selected answer for this visit and question.');return}
    if(dom.activeElement?.type==='range'&&state==='value'){
      paint($('.reading'),answerValue(q,current().answers[q.id]))
      const ref=data.visits[baseIndex()]
      if(ref&&$('.versus')){
        const prior=ref.answers[q.id]
        paint($('.versus'),'<span>'+esc(ref.label)+' · '+esc(format(q,prior))+'</span>'+(prior.state==='value'?'<b>'+((value-prior.value)>0?'+':'')+esc(value-prior.value)+'</b>':''))
      }
      if(!editFrame)editFrame=requestAnimationFrame(()=>{
        editFrame=0
        if(disposed||!draft)return
        sections=colourSections(sectionList(data,visit),palette(theme))
        drawStage()
      })
    }else render()
  }
  function refreshTransport(){
    const periods=sample==='Body journal'?['Start','1 wk','3 wk','2 mo','4 mo','9 mo','1 yr','2 yr']:[]
    const n=data.visits.length, origin=Math.max(0,Math.min(n-9,visit-4))
    const opts=[['previous','Previous visit'],['none','Off'],...data.visits.map((item,i)=>[i,item.label])]
    paint($('#transport'),`
    <div class="player">
      ${button('play',timer?'pause':'play',timer?'Pause visits':'Play visits',n<2?'disabled':'')}
      <div><span class="eyebrow">Visit</span><b>${pad(visit+1)} <small>/ ${pad(n)}</small></b></div>
    </div>
    <div class="track">
      ${button('prev','previous','Previous visit',visit===0?'disabled':'')}
      <div class="stops">${data.visits.slice(origin,origin+9).map((v,i)=>{
        i+=origin
        return `<button data-stop="${i}" aria-label="${esc(v.label)}" aria-pressed="${visit===i}" title="${esc(v.label)} ${esc(periods[i]||'')}" class="${i===baseIndex()?'prev':''} ${i<visit?'past':''}"><i></i><span>${esc(periods[i]||pad(i+1))}</span></button>`
      }).join('')}</div>
      ${button('next','arrow','Next visit',visit===n-1?'disabled':'')}
    </div>
    <div class="compare">${icon('compare')}<label>Compare with<select id="compare" aria-label="Compare with">${options(opts,compare)}</select></label>
     ${demos?button('add','plus','Add fictional visit'):''}</div>`)
  }
  function textView(){
    const ref=data.visits[baseIndex()]
    paint(flat,'<div class="textview"><h2>Selected reports</h2><table><thead><tr><th>Question</th><th>'+esc(current().label)+'</th>'+(ref?'<th>'+esc(ref.label)+'</th>':'')+'</tr></thead><tbody>'+
      data.questions.map((q,i)=>'<tr><th><button data-q="'+i+'">'+esc(q.text)+'</button></th><td>'+esc(format(q,current().answers[q.id]))+'</td>'+(ref?'<td>'+esc(format(q,ref.answers[q.id]))+'</td>':'')+'</tr>').join('')+'</tbody></table></div>')
  }
  function drawStage(){
    const colors=palette(theme),q=query(), active=sections.findIndex(s=>s.name===q.section)
    const wasTimeline=dom.activeElement?.closest('.dm-history')
    historyCleanup?.();historyCleanup=null
    flat.replaceChildren()
    flat.hidden=!isFlat();world.hidden=isFlat()
    stage?.pause(isFlat())
    if(mode==='text')return textView()
    if(mode==='timeline'){
      historyCleanup=historyView({root:flat,projection:data,question,visit,baseline:baseIndex(),colors,selectVisit:pickVisit,regions})
      if(wasTimeline) $('.dm-history [aria-pressed=true]')?.focus({preventScroll:true})
      return
    }
    if(!stage)stage=makeStage(world,pick,announce,()=>{$('[data-action=vr]').hidden=false})
    if(!stage){
      mode='timeline';render();announce('3D unavailable here. Timeline and Text are available.');return
    }
    const spatial=mode==='graph'||mode==='observatory'
    const local=demoBody()
    stage.update({mode,colors,sections,active,questions:data.questions,question,visit:current(),local,motion})
    $('#viewlabel').textContent=spatial?(mode==='graph'?'Topic connections':'Topic orbits'):local?'Reported locations':'Topic map'
    $('.hint').textContent=mode==='graph'?'Branch = topic · Point = question':mode==='observatory'?'Planet = topic · Moon = question':'Drag to rotate · Pinch or scroll to zoom'
  }
  function render(){
    if(disposed)return
    const previous=dom.activeElement
    const key=previous?.id?'#'+previous.id:['action','section','mode','stop','visit','q','topicq','state','pick'].flatMap(k=>previous?.dataset[k]!==undefined?['['+att(k).trim()+'="'+previous.dataset[k]+'"]']:[])[0]
    const colors=palette(theme),q=query()
    sections=colourSections(sectionList(data,visit),colors)
    const active=sections.findIndex(s=>s.name===q.section)
    lastChoice[active]=question
    for(const [k,v] of Object.entries(colors))if(typeof v==='string')wrap.style.setProperty('--'+k,v)
    wrap.style.colorScheme=colors.dark?'dark':'light'
    shell.dataset.mode=mode;shell.dataset.size=size
    shell.classList.toggle('flat',isFlat())
    shell.classList.toggle('wide',size==='Focus'&&!isFlat())
    dom.querySelectorAll('.toolbar [data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)))
    drawTopics(active);drawDetails();refreshTransport();drawStage()
    if(previous && !previous.isConnected && key && !popup.open) $(key)?.focus({preventScroll:true})
    const wide=$('[data-action=wide]')
    wide.title=size==='Focus'?'Exit focus':'Expand visualisation'
    wide.setAttribute('aria-label',wide.title)
    if(!first)announce(titleFor(q)+' · '+current().label+' · '+format(q,current().answers[q.id]))
    first=false
  }
  listen(wrap,'click',e=>{
    const btn=e.target.closest('button')
    if(!btn)return
    const d=btn.dataset,action=d.action
    if(!action && !['state','mode','section','stop','visit','sample','motion','theme','size','q','topicq'].some(k=>d[k]!=null))return
    if(action!=='play')stop()
    if(d.theme){theme=d.theme;render();popup.close();return}
    if(d.sample&&demos){setSample(d.sample);return}
    if(d.motion){motion=d.motion==='Animate';render();popup.close();return}
    if(d.size){setSize(d.size);popup.close();return}
    if(d.state){edit(d.state);return}
    if(action==='minimum'){edit('value',query().min);return}
    if(d.mode){
      mode=d.mode;restoreMode=null
      const left=isFlat()&&size==='Focus'
      if(left)size='Full'
      render()
      if(left)announce(modeName(mode)+' uses the full layout. Focus ended.')
      return
    }
    if(d.section!=null){pickSection(+d.section);return}
    if(d.q!=null){question=+d.q;render();return}
    if(d.topicq!=null){question=+d.topicq;render();return}
    if(d.stop!=null||d.visit!=null){pickVisit(d.stop??d.visit);return}
    if(action==='notes'&&demos)return menu('notes')
    if(action==='help'||action==='studio')return menu(action)
    if(action==='close')return popup.close()
    if(action==='restore'&&demos)return setSample(sample)
    if(action==='play')return autoplay()
    if(action==='prev'||action==='next')return pickVisit(visit+(action==='prev'?-1:1))
    if(action==='wide'){setSize(size==='Focus'?'Full':'Focus');return}
    if(action==='rotate')stage?.orbit.rotate(Math.PI,0)
    if(action==='plus')stage?.orbit.zoom(1.28)
    if(action==='minus')stage?.orbit.zoom(1/1.28)
    if(action==='reset')stage?.orbit.reset()
    if(action==='focus')stage?.focus()
    if(action==='vr')stage?.enter()
    if(demos&&action==='edit'){editStart();render();$('#modify')?.focus({preventScroll:true});return}
    if(demos&&action==='add'){
      if(!draft)editStart()
      const next=structuredClone(data)
      next.visits.push({label:'Visit '+(data.visits.length+1),answers:Object.fromEntries(data.questions.map(q=>[q.id,{state:'missing'}]))})
      data=validate(next,{demo:true});visit=data.visits.length-1;compare='previous'
      if(size==='Focus')size='Full'
      render();$('#modify')?.focus();return
    }
    if(demos&&(action==='save'||action==='cancel')){
      if(action==='cancel'&&snapshot)({data,visit,question,compare}=snapshot)
      draft=false;snapshot=null;render();$('[data-action=edit]')?.focus({preventScroll:true});return
    }
    refreshTransport()
  })
  listen(wrap,'input',e=>{
    if(e.target.id==='modify'&&e.target.type==='range')edit('value',Number(e.target.value))
  })
  listen(wrap,'change',e=>{
    const el=e.target
    if(el.id==='modify'){
      if(el.type==='range'){render();return}
      if(el.value)edit('value',query().type==='boolean'?el.value==='true':el.value)
      return
    }
    if(el.id==='question'){stop();question=+el.value;render()}
    if(el.id==='compare'){compare=el.value;render()}
  })
  listen(wrap,'keydown',e=>{
    if(e.target.dataset.stop!=null&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
      e.preventDefault();stop()
      pickVisit(e.key==='Home'?0:e.key==='End'?data.visits.length-1:visit+(e.key==='ArrowRight'?1:-1))
      $('[data-stop="'+visit+'"]')?.focus()
    }
    if(e.key==='Escape'&&!popup.open&&size==='Focus')setSize('Full')
  })
  listen(reduced,'change',()=>{motion=false;stop();render()})
  listen(document,'visibilitychange',()=>{if(document.hidden){stop();refreshTransport()}})
  listen(popup,'close',()=>{
    const el=settingsButton?.getClientRects().length?settingsButton:$('.actions [data-action=studio]')
    el?.focus({preventScroll:true})
  })
  function dispose(){
    if(disposed)return
    disposed=true;cancelAnimationFrame(editFrame);stop();hostSignal.abort();historyCleanup?.();stage?.dispose();mount.remove()
    if(instances.get(root)===dispose)instances.delete(root)
    data=null;projection=null;demos=null;snapshot=null;historyCleanup=null;stage=null
    wrap.replaceChildren()
  }
  instances.set(root,dispose)
  try{render()}catch(e){dispose();throw e}
  return dispose
}
