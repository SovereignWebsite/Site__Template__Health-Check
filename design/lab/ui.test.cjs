
'use strict'
// Execute the real UI functions against a minimal document surface. This exercises
// rendered content and state transitions. It cannot test CSS, pointer or focus.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const {join} = require('node:path')
const read = file=>fs.readFileSync(join(__dirname,'../../site/designs/lab',file),'utf8')
const health=fs.existsSync(join(__dirname,'../../site/designs/lab','health.js'))
const list=health?['health-data.js','garden.js','health.js']:['run.js','map.js','app.js']
const source=['tokens.js',...list,'common.js','briefs.js','packs.js','start.js'].map(read).join('\n')
function page(search='',code=source){
 const elems={}
 const element=k=>elems[k]??={dataset:{},style:{},addEventListener(){},querySelector:element,
 querySelectorAll(){return []},focus(){},getBoundingClientRect(){return {top:0,bottom:200}},
 showModal(){this.open=true},close(){this.open=false},scrollIntoView(){}}
 const context=vm.createContext({URLSearchParams,location:{search},matchMedia:()=>({matches:false}),
  document:{querySelector:element,documentElement:element('html'),addEventListener(){}},
  requestAnimationFrame:fn=>fn(),setTimeout:fn=>fn(),window:{innerHeight:820,scrollTo(){}}})
 vm.runInContext(code,context)
 return code=>vm.runInContext(code,context)
}
test('25 combinations use 5 distinct instructions, preserve one main heading and expose the chooser',()=>{
 const first=new Set()
 for(let i=1;i<=5;i++)for(const t of ['clay','lagoon','lilac','carbon','ink']){
  const ui=page('?theme='+t+'&design='+i)
  const html=ui('root.innerHTML')
  assert.equal(ui('theme'),t)
  assert.equal(ui('design'),i-1)
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1)
  assert.doesNotMatch(html,/undefined|NaN|<script/)
  first.add(html.match(/<h1[^>]*>(.*?)<\/h1>/s)[1])
  assert.match(html,/Choose a design/)
  ui('choose(true)')
  assert.equal((ui('modal.innerHTML').match(/class="mirror bodyframe"/g)||[]).length,5)
 }
 assert.equal(first.size,5)
})
test('No automated external I/O in the demo modules',()=>{
 assert.doesNotMatch(source,/\b(fetch|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|WebSocket|indexedDB|eval)\b/)
})
test('Developer, customer and palette drawers open separately',()=>{
 const ui=page()
 for (const fn of ['showFork','custom','palette']) {
  ui(fn+'()')
  assert.ok(ui('modal.open && modal.innerHTML.length>200'))
  ui('closeBox()')
 }
})
if(health){
 test('An edit survives design changes. A shared report is a fixed subset. Reset clears state.',()=>{
  const ui=page(), click=a=>ui("act('"+a+"')")
  click('begin');click('plus-0');click('continue')
  assert.equal(ui('answers.sleep_hours'),8)
  click('review');click('save');click('report');click('samplepair');click('previewshare');click('grant')
  assert.equal(ui('Object.keys(shared).length'),2)
  assert.equal(ui('shared.sleep_hours'),8)
  click('begin');click('minus-0')
  assert.equal(ui('shared.sleep_hours'),8)
  assert.equal(ui('answers.sleep_hours'),7.5)
  click('report');click('read')
  assert.doesNotMatch(ui('modal.innerHTML'),/alcohol|vape|mood|stress/i)
  click('revoke');assert.equal(ui('shared'),null)
  click('restart');assert.ok(ui('!saved&&!edited&&!shared&&!marked.size'))
 })
 test('The journal scales points to the largest value and shows zero without a minimum height',()=>{
  const ui=page()
  ui('answers.sleep_hours=0')
  const levels=[...ui('view(1)').matchAll(/data-point-y="([\d.]+)"/g)].map(m=>Math.round(100*(182-Number(m[1]))/148))
  assert.deepEqual(levels,[81,88,94,100,75,88,0])
 })
 test('The locked answer list stays reachable when all selection buttons are disabled',()=>{
  const ui=page()
  ui("act('report');act('samplepair');act('grant')")
  const html=ui('root.innerHTML')
  assert.match(html,/<div class="checklist" role="region" aria-label="[^"]+" tabindex="0">/)
  assert.equal((html.match(/data-act="mark-[^"]+"[^>]* disabled/g)||[]).length,18)
  ui("act('revoke')")
  assert.doesNotMatch(ui('root.innerHTML'),/class="checklist"[^>]*tabindex/)
 })
 test('All five illustrated chapters, journal entries and summary render',()=>{
  const ui=page()
  for(let i=0;i<=5;i++)assert.doesNotMatch(ui('chapter='+i+';view(0)'),/undefined|NaN/)
  for(let i=0;i<=6;i++)assert.doesNotMatch(ui('visit='+i+';view(1)'),/undefined|NaN/)
  ui("act('answer-2-1')");assert.equal(ui('answers.wake_rested'),'No')
 })
}else{
 test('All scenarios render across five views through confirmation, including retries',()=>{
  for (const key of ['shared','denied','isolated','control','partial','delay']) {
   const ui=page()
   ui("run=createRun(7,'"+key+"')")
   for(let step=0;step<9;step++){
    for(let i=0;i<5;i++)assert.doesNotMatch(ui('view('+i+')'),/undefined|NaN/)
    if(ui('run.snapshot().stage')===6)break
    ui("act('next',{dataset:{rev:run.snapshot().revision}})")
    if(ui('modal.open'))ui("act('confirm')")
   }
   assert.equal(ui('run.snapshot().stage'),6)
   assert.equal(ui('run.snapshot().files.length'),2)
  }
 })
 test('Closing a paused or unfinished comparison cannot imply a completed check',()=>{
  const ui=page()
  ui("run=createRun(8,'denied');run.next(0);run.next(1);clean();act('confirm')")
  assert.match(ui('view(0)'),/Run closed/)
  assert.doesNotMatch(ui('view(0)'),/Match account|Check C before/)
 })
}


test('Each design opens with its own palette and remembers only its own override',()=>{
 const expected=health?['clay','carbon','lilac','ink','lagoon']:['carbon','lilac','lagoon','ink','clay']
 for(let i=0;i<5;i++)assert.equal(page('?design='+(i+1))('theme'),expected[i])
 const ui=page()
 ui('choose()')
 assert.deepEqual([...ui('modal.innerHTML').matchAll(/class="preview [^"]*" data-theme="(\w+)"/g)].map(x=>x[1]),expected)
 ui('choose(true,true)')
 assert.equal((ui('modal.innerHTML').match(new RegExp('data-theme="'+expected[0]+'"','g'))||[]).length,5)
 ui("setTheme('ink');setDesign(1);draw()")
 assert.equal(ui('theme'),expected[1])
 ui("setDesign(0);draw()")
 assert.equal(ui('theme'),'ink')
})
test('Admin design pack routes use the authored palette, sample-free exports and local assets',()=>{
 for(let i=0;i<5;i++){
  const ui=page('?pack='+(i+1)),html=ui('root.innerHTML')
  assert.match(html,/Design packs/)
  assert.doesNotMatch(html,/undefined|NaN|<script/)
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1)
  assert.ok(ui('briefs['+i+'].do.length>=3 && briefs['+i+'].avoid.length>=3'))
  for(const file of ui('packAssets('+i+')'))assert.ok(read(file).length>0)
  assert.ok(ui('packData('+i+').identity')==='cg-1.design@dinis')
  assert.doesNotMatch(ui('JSON.stringify(packData('+i+'))'),/"answers":|"files":|"events":/)
 }
})


test('HC4-L1: schema labels, units and options are escaped before they reach HTML',()=>{
 if(!health)return
 const ui=page()
 ui("healthQuestions.forEach(q=>{q.label='<img src=x onerror=1>'+q.label;if(q.unit)q.unit='<x-i>'+q.unit;if(q.labels)q.labels={min:'<x-b>min',max:'<x-b>max'};if(q.options.length)q.options=q.options.map(o=>'<x-u>'+o)})")
 ui("healthQuestions.forEach(q=>{q.group='<x-s>'+q.group});groups.splice(0,groups.length,...new Set(healthQuestions.map(q=>q.group)))")
 const html=ui("healthQuestions.map(questionUI).join('')+answerList(answers)")
 assert.ok(!/<img|<x-/.test(html),'raw markup from the schema reached the page')
 assert.ok(html.includes('&lt;img src=x onerror=1&gt;'))
 // Group names reach the chapter guide, the atlas, the split view and the summary.
 const views=ui("[0,1,2,3,4].map(c=>{chapter=c;return view(0)}).join('')+view(2)+view(3)+(chapter=5,view(0))")
 assert.ok(!/<img|<x-/.test(views),'raw markup from the schema reached a view')
 assert.ok(views.includes('&lt;x-s&gt;'))
})

test('Design packs escape every brief, name, rule and token before they reach HTML',()=>{
 const ui=page('?pack=1')
 ui("const mark=v=>typeof v==='string'?'<s>'+v:Array.isArray(v)?v.map(mark):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,mark(x)])):v;"+
  "briefs.forEach((b,i)=>{const m=mark(b);for(const k of Object.keys(b))if(k!=='references')b[k]=m[k]});"+
  "concepts.forEach(c=>{c[0]='<s>'+c[0]});sharedRules.forEach(r=>{r[0]='<s>'+r[0];r[1]='<s>'+r[1]})")
 for(let i=0;i<5;i++){
  ui('openPack('+i+')')
  const html=ui('root.innerHTML')
  assert.doesNotMatch(html,/<s>/,'raw markup in pack '+(i+1))
  assert.match(html,/&lt;s&gt;/)
 }
})
// cl-1.google.dev review N1 on 26dcb2d (house rule since HC4-L1): constants pass through esc() too, so a product
// name, repository or stamp label with markup characters renders as text.
test('the header, footer and stamp escape the product name, repository and label',()=>{
 if(!health)return
 const odd='A <b>"lab"</b> & co'
 const code=source.replace("const product='Health check'","const product="+JSON.stringify(odd))
  .replace("repository='Site__Template__Health-Check'","repository='x\"><b>r</b>'")
 assert.notEqual(code,source)
 const ui=page('?design=1',code),html=ui('root.innerHTML')
 assert.doesNotMatch(html,/<b>/)
 assert.match(html,/A &lt;b&gt;&quot;lab&quot;&lt;\/b&gt; &amp; co<\/a>/)
 assert.match(html,/aria-label="A &lt;b&gt;&quot;lab&quot;&lt;\/b&gt; &amp; co"/)
 assert.match(html,/x&quot;&gt;&lt;b&gt;r&lt;\/b&gt;" rel=/)
 assert.equal(ui("stamp('<i>\"x\"</i>')"),'<p class="tagline"><strong>&lt;i&gt;&quot;x&quot;&lt;/i&gt;</strong><span class="sample">Sample answers</span></p>')
})
