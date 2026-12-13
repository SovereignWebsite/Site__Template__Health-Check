
const $=sel=>document.querySelector(sel), root=$('#root'),modal=$('#modal'),live=$('#live')
function feedback(i,t,pack=false){
 const url='../feedback/?design='+(Number(i)+1)+'&theme='+encodeURIComponent(t)+(pack?'&view=pack':'')
 return `<a class="btn feedback" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="Feedback (opens in a new tab)" title="Feedback (opens in a new tab)">${ic('comment')}<span>Feedback</span></a>`
}
const icons={comment:'M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9l-6 4v-4a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2zM8 9h8M8 13h5',arrow:'M4 12h15m-6-6 6 6-6 6',close:'M6 6l12 12M18 6 6 18',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',down:'M6 9l6 6 6-6',code:'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',tick:'M4 12l5 5L20 6',book:'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',export:'M4 16v5h16v-5M12 3v13m-5-5 5 5 5-5',ext:'M6 18 18 6M7 6h11v11',lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3',reset:'M3 11a9 9 0 1 1 2 7M3 4v7h7',back:'M20 12H5l6-6M5 12l6 6',doc:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4',history:'M3 12a9 9 0 1 0 3-6l-3 3M3 4v5h5m4-2v6l3 2',options:'M3 7h7m4 0h7M3 17h11m4 0h3M10 5h4v4h-4zM14 15h4v4h-4z'}
const ic=s=>`<svg class="ic" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[s]}"/></svg>`
const B=(act,label,cls='',extra='')=>`<button type="button" data-act="${act}" class="${cls}" ${extra}>${label}</button>`
const link=(url,name,cls='')=>`<a href="${url}" rel="noopener noreferrer" target="_blank" class="${cls}">${name}</a>`
const esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const names=['Clay','Lagoon','Iris','Carbon','High contrast']
const pulse=`<svg aria-hidden="true" viewBox="0 0 36 36"><rect width="36" height="36" rx="11" fill="var(--accent)"/><path d="M5 19h7l3-9 6 16 3-7h7" fill="none" stroke="var(--on-accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`
const glyph=`<svg aria-hidden="true" viewBox="0 0 36 36" fill="none"><path d="M2 22L17 30L33 22V27L17 35L2 27Z" fill="var(--fg)"/><path d="M2 14L17 22L33 14V19L17 27L2 19Z" fill="var(--fg)"/><path d="M2 10L17 2L33 10L17 18Z" fill="var(--accent)"/></svg>`
const sw='https://sovereignwebsite.ai/',gh='https://github.com/SovereignWebsite/'
const params=new URLSearchParams(location.search)
// Each layout has an authored starting palette. Explicit changes belong to that layout.
const defaultThemes=['clay','carbon','lilac','ink','lagoon']
const byDesign=[...defaultThemes]
const themeName=t=>names[Object.keys(colours).indexOf(t)]
let design=0,unique=0,lastFocus,compareMode=false
if(/^[1-5]$/.test(params.get('design')))design=Number(params.get('design'))-1
if(Object.hasOwn(colours,params.get('theme')))byDesign[design]=params.get('theme')
let theme=byDesign[design]
function setDesign(i){design=i;theme=byDesign[i]}
function setTheme(t){byDesign[design]=theme=t}
function miniature(i,t){
 const was=theme
 try {theme=t;return view(i,true)} finally {theme=was}
}
function announce(msg){live.textContent='';setTimeout(()=>live.textContent=msg,40)}
function draw(focus='',msg=''){
 theme=byDesign[design]
 const url=new URLSearchParams()
 url.set('design',design+1);url.set('theme',theme)
 if(typeof history!=='undefined'&&location.protocol.startsWith('http')){try{history.replaceState(null,'','?'+url.toString()+location.hash)}catch{}}
 document.documentElement.dataset.theme=theme
 document.documentElement.dataset.design=String(design+1)
 root.innerHTML=`<header><div class="wrap head"><a class="brand" href="../../">${pulse}${esc(product)}</a>
 <nav class="sitenav" aria-label="${esc(product)}"><a href="../../visit/?example=1">Try an example</a><a href="../">Designs</a><a href="../../privacy/">Privacy</a></nav>
 <div class="nav labbar" role="group" aria-label="Design lab"><span class="labname wideonly">Design lab</span>
 ${B('designs',ic('grid')+'<span class="fullword">Choose a design</span><span class="mini">Designs</span>','','aria-label="Choose a design"')}
 ${B('themes','<span class="themeDot" aria-hidden="true"></span><span class="hidetab paletteName">'+themeName(theme)+'</span>'+ic('down'),'','aria-label="Choose a theme"')}
 ${feedback(design,theme)}</div></div></header>
 <main id="main" tabindex="-1" class="wrap bodyframe" data-design="${design}">${view(design)}</main>
 <div class="wrap labfoot" id="labcredits"><div class="foot-brand"><a class="brand" href="../../">${pulse}${esc(product)}</a><p class="hint">${esc(disclaimer)}</p><p class="hint">Built by ${link(sw,'Sovereign Website')}</p></div>
 <nav aria-labelledby="foot-product"><h2 id="foot-product">Product</h2><ul><li><a href="../../">Home</a></li><li><a href="../../how-it-works/">How it works</a></li><li><a href="../../privacy/">Privacy</a></li><li><a href="../../terms/">Terms</a></li></ul></nav>
 <nav aria-labelledby="foot-lab"><h2 id="foot-lab">Design lab</h2><ul><li><a href="../">All designs</a></li><li>${B('compare','Compare designs')}</li><li>${B('packs','Design packs')}</li></ul></nav>
 <nav aria-labelledby="foot-build"><h2 id="foot-build">Build with it</h2><ul><li>${B('fork','API &amp; fork')}</li><li>${B('custom','Get a custom version')}</li><li>${link(esc(gh+repository),'Source code')}</li></ul></nav></div>`
 const target=$('#sitefooter')
 if(target?.prepend){target.querySelector('#labcredits')?.remove();target.prepend($('#labcredits'))}
 if(focus){let el=root.querySelector(focus)||$('#main');if(el.disabled)el=el.closest('.counter')?.querySelector('button:not(:disabled)')||$('#main');el.focus({preventScroll:true});const r=el.getBoundingClientRect();if(r.top<0||r.bottom>window.innerHeight||(!focus.startsWith('[data-act="themes')&&r.top<76&&el.closest?.('main')))el.scrollIntoView({block:'nearest'})}
 if(msg)announce(msg)
}
function box(title,content,wide=false){
 if(!modal.open)lastFocus=document.activeElement
 modal.className=wide?'wide':''
 modal.innerHTML=`<div class="between dhead"><h2 id="dialogtitle">${title}</h2>${B('close',ic('close'),'','aria-label="Close" autofocus')}</div><div class="stack dcontent">${content}</div>`
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
 modal.querySelector('[autofocus]').focus({preventScroll:true})
}
function closeBox(){modal.close();const el=lastFocus?.isConnected?lastFocus:lastFocus?.dataset?.act&&root.querySelector('[data-act="'+lastFocus.dataset.act+'"]');if(el)el.focus({preventScroll:true})}
function choose(compare=false,fixed=false){
 compareMode=compare
 const original=beforeImage?`<div class="preview"><div class="shot"><img src="${beforeImage}" alt="Original five-button test, version 0.1.7"></div>${B('original','Before · v0.1.7<small>Open the supplied screenshot.</small>','pick')}</div>`:''
 const cards=concepts.map(([name,note],i)=>{
  const t=fixed?theme:byDesign[i]
  return `<div class="preview ${i===design?'selected':''}" data-theme="${t}"><div class="shot" inert aria-hidden="true"><div class="mirror bodyframe" data-design="${i}">${miniature(i,t)}</div></div>${B((fixed?'fixed-':'design-')+i,'<span class="between"><b>'+name+'</b><span class="tname">'+themeName(t)+'</span></span><small>'+note+'</small>','pick','aria-pressed="'+(i===design)+'"')}</div>`
 }).join('')
 box(compare?'Compare designs':'Choose a design',`<div class="between"><p class="small">${fixed?'Comparing all layouts in '+themeName(theme)+'.':'Each design has its own palette. Your progress stays with you.'}</p>${B(fixed?'unpin':'pin',fixed?'Show individual palettes':'Compare all in '+themeName(theme),'line')}</div><div class="${compare?'compare':'chooser'}">${compare?original:''}${cards}</div>
 <div class="between">${B(compare?'designs':'compare',compare?'Design chooser':'Larger previews '+ic('arrow'),'line')}${beforeImage?B('original','View original','flat'):''}${B('packs','Admin · Design packs '+ic('book'),'flat')}</div>`,true)
 const resize=()=>modal.querySelectorAll('.mirror').forEach(el=>{el.style.transform='scale('+(el.parentElement.clientWidth/1060)+')'})
 resize();requestAnimationFrame(resize)
 if(window.ResizeObserver){const observer=new ResizeObserver(resize);observer.observe(modal);modal.addEventListener('close',()=>observer.disconnect(),{once:true})}
}
function palette(){
 box('Choose a theme',`<p class="small">Choose a palette for ${concepts[design][0]}. Other designs keep their own settings.</p><div class="stack tight">${Object.entries(colours).map(([k,c],i)=>B('theme-'+k,'<span class="row"><span class="swatch" data-colours="'+k+'"><i></i><i></i><i></i><i></i></span>'+names[i]+(k===defaultThemes[design]?' · Default':'')+'</span>'+(k===theme?ic('tick'):''),'choice','aria-pressed="'+(k===theme)+'"')).join('')}</div>`)
}
function download(name,text,type='text/plain'){
 const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a')
 a.download=name;a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
const salesDraft=()=>[product,'Scope: '+$('#part').value,'Design: '+concepts[design][0],'Theme: '+names[Object.keys(colours).indexOf(theme)],$('#brief').value].join('\n')
function custom(){
 box('Make it yours',`<p>Sovereign Website offers paid customisation. Start with this template or ask us to build one component into your product.</p>
 <label class="stack tight">What would you like? <select id="part">${parts.map(label=>'<option>'+label+'</option>').join('')}</select></label>
 <label class="stack tight">Project notes<textarea id="brief" rows="3" maxlength="650">Please send an estimate, delivery options and timescale for this customisation.</textarea></label>
 <p class="hint">The draft includes your scope, design, theme and notes. Leave out private data. Open it in your mail app to review before sending to agent@riskmandate.ai.</p>
 <div class="row">${B('savebrief','Save draft '+ic('export'),'line')}<a class="btn main" id="email">Open email draft ${ic('ext')}</a></div>
 <p class="small">${link(sw,'Visit Sovereign Website')} · ${link(sw+'how-it-works.html','How delivery works')}</p>`)
 const field=$('#brief'),update=()=>{$('#email').href='mailto:agent@riskmandate.ai?subject='+encodeURIComponent('Custom '+product)+'&body='+encodeURIComponent(salesDraft())}
 $('#part').onchange=update;field.oninput=update;update()
}
function showFork(){
 const repo=gh+repository
 box('API &amp; fork',`<h3>Start with the source</h3><p class="small">The repository contains the original product. These new designs are proposals under review. Review the licence, configuration and safety notes before reuse.</p>
 <div class="row">${link(repo,'View repository '+ic('ext'),'btn line') }${link(repo+'/fork','Fork on GitHub '+ic('ext'),'btn main')}</div>${devInfo()}<div class="rule">${B('custom','Ask us to customise this '+ic('arrow'),'flat')}</div>`)
}
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-act]')
 if(!el||el.disabled||el.closest('[inert]'))return
 const a=el.dataset.act
 if(a==='close')return closeBox()
 if(a==='pin'||a==='unpin')return choose(compareMode,a==='pin')
 if(a.startsWith('proof-')||a==='packs'||a.startsWith('pack-'))return packAction(a)
 if(a==='designs'||a==='compare')return choose(a==='compare')
 if(a==='themes')return palette()
 if(a.startsWith('theme-')||a.startsWith('design-')||a.startsWith('fixed-')){
  const change=a.startsWith('theme-')
  if(change)setTheme(a.slice(6));else {const t=theme;setDesign(Number(a.split('-')[1]));if(a.startsWith('fixed-'))setTheme(t)}
  closeBox();if(!change)window.scrollTo(0,0);draw(change?'[data-act="themes"]':'[data-act="designs"]',change?'Theme changed':concepts[design][0]);return
 }
 if(a==='fork')return showFork()
 if(a==='custom')return custom()
 if(a==='savebrief')return download('custom-project.txt',salesDraft())
 if(a==='original')return box('Original · v0.1.7',`<img class="fullimg" src="${beforeImage}" alt="Original Drive test with five equally weighted buttons and a results log">${B('compare','Back to comparison','line')}`,true)
 act(a,el)
})
modal.addEventListener('click',e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeBox()}})

