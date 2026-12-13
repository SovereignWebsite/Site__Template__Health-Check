// Public design handoff. Material comes from the authored briefs, never from a visit or run.
const wellbeing=repository==='Site__Template__Health-Check'
const packAssets=i=>wellbeing?[['health1.svg'],['health2.svg'],['orchard.webp','worlds.webp'],['health4.svg'],['health5.svg']][i]:[['appdata1.svg'],['glass.webp'],['appdata3.svg'],['appdata4.svg'],['appdata5.svg']][i]
const packKind=wellbeing?['Editorial','Data story','Playful','High contrast','Corporate']:['Spatial','Friendly','Corporate','Technical','Editorial']
const sharedRules=[
 ['Keep the navigation still','When a section changes, keep the masthead, mode and active menu in place. Change the content pane. Restore focus to the opener on close.'],
 ['Start with a stranger','At 390 × 844 and on iPad, ask a new visitor to name the task and predict the first tap before scrolling. Record what they do.'],
 ['Compare one decision','Keep a common fictional example across all layouts. Try the authored palettes first, then hold the theme fixed to compare the flow.'],
 ['Make the consequence visible','Say which records change, who can see them and what survives. Pair changes with direct visual and text feedback. Make cancellation safe.'],
 ['Keep every action reachable','Aim for 44 × 44 CSS pixels or larger. Test keyboard, VoiceOver, text zoom, Split View, portrait, landscape and reduced motion. Keep all essential information in the still frame.'],
 ['Require evidence','Record the version and what was seen, severity and visibility separately. Name a smaller alternative, assign the fix and rerun the same interaction before closing.']
]
function packData(i){
 const theme=defaultThemes[i]
 return {identity:'cg-1.design@dinis',revision:2,product,design:i+1,name:concepts[i][0],direction:packKind[i],theme,themeName:themeName(theme),
  ...briefs[i],assets:packAssets(i),tokens:Object.fromEntries(colourNames.map((k,n)=>[k,colours[theme][n]])),sharedRules,
  repository,source:'site/designs/lab/',references:['https://ux.sgit.ai/method/','https://ux.sgit.ai/principles/','https://influences.sgit.ai/register/design/index.html','https://influences.sgit.ai/register/bret-victor/index.html']}
}
const packCSS=i=>':root {\n  color-scheme: '+(['ink','carbon'].includes(defaultThemes[i])?'dark':'light')+';\n'+Object.entries(packData(i).tokens).map(([k,v])=>'  --'+k+': '+v+';').join('\n')+'\n  --target: 44px;\n  --body: 1.0625rem;\n  --serif: Georgia, serif;\n  --sans: system-ui, sans-serif;\n  --mono: ui-monospace, monospace;\n}\n'
let packIndex=0,returnY=0
function openPack(i,focus=false){
 packIndex=i
 const d=packData(i), art=d.assets, txt=x=>esc(x)
 const ruleList=items=>'<ul>'+items.map(t=>'<li>'+txt(t)+'</li>').join('')+'</ul>'
 const artLinks=art.map(file=>`<a download href="${txt(file)}">${ic('export')}${txt(file)}</a>`).join('')
 const demo=wellbeing?['Try a sample visit','Compare visits','Pick a topic','Review report','Print sample'][i]:['Create test file','Start a run','Inspect file','View request','Record prediction'][i]
 document.documentElement.dataset.theme=d.theme
 document.documentElement.dataset.design=String(i+1)
 if(typeof history!=='undefined'&&location.protocol.startsWith('http')){try{history.replaceState(null,'','?pack='+(i+1))}catch{}}
 const old=$('#sitefooter')
 if(old?.prepend)old.querySelector('#labcredits')?.remove()
 root.innerHTML=`<header><div class="wrap head"><div class="brand">${glyph}<span>Design packs</span></div><div class="row"><span class="small hidetab">Admin &nbsp; / &nbsp; ${product}</span>${feedback(i,d.theme,true)}${B('pack-back',ic('back')+' Demo','line')}</div></div></header>
 <main class="wrap pk" id="main" tabindex="-1">
 <nav class="pkSide" aria-label="Design packs">${concepts.map(([n],j)=>B('pack-'+j,'<span>0'+(j+1)+'</span><b>'+txt(n)+'</b>','','aria-label="Pack '+(j+1)+' · '+txt(n)+'"'+(j===i?' aria-current="page"':''))).join('')}</nav>
 <article class="pkBody" data-style="${packKind[i]}">
 <div class="pkIntro"><div class="stack"><div class="kicker">0${i+1} &nbsp; / &nbsp; ${txt(d.direction)} · ${txt(d.themeName)}</div><h1>${txt(d.name)}</h1>
 <p class="aim">${txt(d.aim)}</p><p class="small">${txt(d.audience)}</p><div class="row">${B('pack-try','Try this design '+ic('arrow'),'main') }${B('pack-json','Brief JSON '+ic('export'),'line')}</div></div>
 <figure><img src="${art[0]}" alt="${txt(d.mood.join(', '))}" width="800" height="500"></figure></div>
 <section><div class="between"><h2>Mood board</h2><span class="hint">${d.mood.map(txt).join(' &nbsp; · &nbsp; ')}</span></div>
 <div class="samples"><div class="typeplate"><span class="hint">Type &amp; action</span><strong>Aa 01</strong><span class="exampleAction">${demo} ${ic('arrow')}</span></div>
 <div class="paletteGrid">${['bg','surface','fg','muted','accent','on-accent','other','wash'].map(k=>`<div><i class="p-${k}"></i><div><small>${k}</small><code>${txt(d.tokens[k])}</code></div></div>`).join('')}</div>
 ${art[1]?`<figure><img src="${art[1]}" alt="Sleep, activity, food and habits miniatures" width="500" height="500"></figure>`:''}</div>
 <div class="between">${B('pack-css','Download CSS tokens '+ic('export'),'line')}<div class="row pkFiles">${artLinks}</div></div>
 </section>
 <section><h2>Brand &amp; composition</h2><div class="pkRules">${[['Voice',d.voice],['Typography',d.type],['Layout',d.composition],['Artwork',d.imagery],['Motion',d.motion],['Use in a fork','Use the artwork above for the cover or a chapter opener. Keep sample values in live HTML or SVG. Preserve the palette roles across all five themes.']].map(([n,s])=>`<div><h3>${n}</h3><p>${txt(s)}</p></div>`).join('')}</div></section>
 <section class="pkRules"><div><h2>Do</h2>${ruleList(d.do)}</div><div><h2>Avoid</h2>${ruleList(d.avoid)}</div></section>
 <section class="pkTest"><h2>Try this with a user</h2><p>${txt(d.test)}</p>${B('pack-try','Open the example '+ic('arrow'),'main')}</section>
 <section><h2>Shared design principles</h2><div class="pkRules">${sharedRules.map(([a,b])=>`<div><h3>${txt(a)}</h3><p>${txt(b)}</p></div>`).join('')}</div>
 <details class="pkFinding"><summary>Interaction example · A stable menu</summary>
 <p>In Full check, choosing Account scrolled the whole page to #account. The masthead and mode disappeared. Select a section here and watch the menu stay put.</p>
 <div class="pkProof"><div class="proofTabs" role="group" aria-label="Stable navigation example">${['Account','Stored data','History','Questions'].map((name,j)=>B('proof-'+j,name,'','aria-pressed="'+(j===0)+'"')).join('')}</div><div class="proofView" aria-live="polite">${proof(0)}</div></div>
 <p>Check the same menu button’s x and y coordinates before and after each tap. Allow one CSS pixel for rounding at the same viewport size. Verify Back, focus, direct links and long content.</p></details>
 <p class="small">Adapted from the ${link(d.references[0],'UX method')}, ${link(d.references[1],'principles')}, ${link(d.references[2],'design register')} and ${link(d.references[3],'direct manipulation examples')}.</p></section>
 <section><h2>Developer handoff</h2><p>Use the JSON brief, CSS variables and artwork with the working source in <code>site/designs/lab/</code>. The demo uses fictional data. The downloaded brief contains design guidance only.</p>
 <div class="row">${B('pack-json','Brief JSON '+ic('export'),'line')}${B('pack-css','CSS tokens '+ic('export'),'line')}${link(gh+repository+'/pull/'+(wellbeing?'4':'1'),'Review source '+ic('ext'),'btn flat')}</div>
 <p class="hint">Sovereign Website · Design proposal 02 · cg-1.design@dinis</p></section></article></main>`
 if(focus)root.querySelector('[data-act="pack-'+i+'"]')?.focus({preventScroll:true})
 window.scrollTo(0,0)
 if(focus)announce(d.name+' design pack')
}
const proof=j=>['<h3>Account</h3><p>Demo mode. No account connected.</p>','<h3>Stored data</h3><p>18 sample answers in this tab. Reload clears them.</p>','<h3>History</h3><p>Six fictional visits and one draft.</p>','<h3>Questions</h3><p>Sleep · Activity · Food and drink · Habits · Wellbeing</p>'][j]
function packAction(a){
 if(a==='packs'){returnY=window.scrollY||0;if(modal.open)closeBox();return openPack(design,true)}
 if(a.startsWith('proof-')){
  const i=Number(a.slice(6))
  $('.proofTabs').querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)))
  $('.proofView').innerHTML=proof(i);return
 }
 if(a==='pack-try'||a==='pack-back'){
  const start=a==='pack-try'
  if(start){setDesign(packIndex);setTheme(defaultThemes[packIndex])}
  draw(start?'#main':'[data-act="packs"]')
  window.scrollTo(0,start?0:returnY)
  return
 }
 const id=(wellbeing?'health-':'appdata-')+(packIndex+1)
 if(a==='pack-json')return download(id+'.json',JSON.stringify(packData(packIndex),null,2),'application/json')
 if(a==='pack-css')return download(id+'.css',packCSS(packIndex),'text/css')
 if(/^pack-[0-4]$/.test(a))openPack(Number(a.slice(-1)),true)
}

