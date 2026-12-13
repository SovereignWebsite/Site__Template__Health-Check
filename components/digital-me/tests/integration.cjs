// Offline, public ES module only. See docs/google-contract-check.md.
const { chromium } = require('playwright')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const assert = require('node:assert/strict')
const read = file => readFileSync(join(__dirname,'..',file),'utf8')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const contract = process.env.DIGITAL_ME_CONTRACT
assert.ok(contract, 'Set DIGITAL_ME_CONTRACT to docs/digital-me in the pinned Health Check checkout')
function pinned(file, hash) {
  const raw = readFileSync(join(contract,'examples',file))
  assert.equal(digest(raw), hash)
  return JSON.parse(raw)
}
const moduleSource = read('dist/digital-me.js')
const fixtures = [
  pinned('four-visits.json','0b588129fe7ae985ea216e9d0055fb9b76ab43ada9cb43c43125c65a36af3c2a'),
  pinned('gaps.json','7394f83ac8930a8f6b1a14b5a1a13187b0715f35292f30714ffba2be88dfd122'),
  JSON.parse(read('site/examples/small.json'))
]

async function exercise({moduleSource,fixtures,body}) {
  const check = (ok,msg) => { if (!ok) throw Error(msg) }
  const fail = msg => {throw Error(msg)}
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
  const root = document.querySelector('main')
  const uri = URL.createObjectURL(new Blob([moduleSource],{type:'text/javascript'}))
  const api = await import(uri)
  URL.revokeObjectURL(uri)
  check(Object.keys(api).join() === 'mount','Unexpected public API')
  const expected = (q,a) => {
    if (a.state === 'missing') return 'Missing'
    if (a.state === 'withheld') return 'Withheld'
    if (q.type === 'choice') return q.options.find(o=>o.value===a.value).label
    if (q.type === 'scale') return a.value+' / '+q.max
    if (q.type === 'boolean') return a.value?'Yes':'No'
    return a.value.toLocaleString('en-GB')+' '+q.unit
  }
  const stale = []
  const removed = () => {
    for (const previous of stale) {
      check(!previous.host.isConnected && !previous.shadow.querySelector('.shell'),'Stale shadow content')
      check(previous.gl.isContextLost(),'WebGL context retained')
    }
  }
  function open(p) {
    const dispose = api.mount(root,p)
    check(typeof dispose === 'function','Expected disposer')
    check(root.querySelectorAll('.dm-mount').length === 1,'Expected one active mount')
    const host = root.querySelector('.dm-mount')
    const shadow = host.shadowRoot
    const one = selector => shadow.querySelector(selector) || fail('Missing '+selector)
    const gl = one('canvas').getContext('webgl2')
    check(gl && !gl.isContextLost(),'WebGL2 unavailable')
    check(!shadow.querySelector('[data-sample],[data-action="add"],[data-action="notes"],[data-action="edit"],[data-pick^="body"]'),'Demo controls or body data leaked')
    return {dispose,shadow,host,gl,one}
  }
  let cells = 0
  const saved = JSON.stringify(fixtures)
  for (const p of fixtures) {
    const viewer = open(p)
    const {one,shadow,dispose} = viewer
    await frame()
    await frame()
    check(shadow.querySelectorAll('#topics button').length === new Set(p.questions.map(q=>q.section)).size,'Wrong topic count')
    for (const mode of ['human','hologram','graph','observatory','timeline','text']) {
      one('.toolbar [data-mode="'+mode+'"]').click()
      await frame()
      check(one('.shell').dataset.mode === mode,'Mode switch failed')
      if (mode === 'timeline') one('.dm-history')
    }
    for (const [i,visit] of p.visits.entries()) {
      one('[data-stop="'+i+'"]').click()
      const rows = shadow.querySelectorAll('.textview tbody tr')
      check(rows.length === p.questions.length,'Wrong row count')
      for (const [j,q] of p.questions.entries()) {
        check(rows[j].querySelector('th').textContent===q.text,'Wrong label')
        check(rows[j].querySelector('td').textContent===expected(q,visit.answers[q.id]),'Wrong current answer')
        if (i) check(rows[j].lastElementChild.textContent===expected(q,p.visits[i-1].answers[q.id]),'Wrong comparison')
        cells++
      }
    }
    one('[data-action="play"]').click()
    stale.push(viewer)
    dispose()
    dispose()
    await frame()
    removed()
    check(!root.querySelector('.dm-mount'),'Disposer left a host')
  }
  check(saved === JSON.stringify(fixtures),'Input mutated')

  const old = open(fixtures[0])
  stale.push(old)
  const next = open(fixtures[2])
  old.dispose()
  await frame()
  removed()
  check(next.host.isConnected && next.one('.shell'),'Stale disposer removed replacement')
  check(!next.shadow.textContent.includes('Sleep quality'),'Previous content visible')
  next.dispose()
  stale.push(next)
  const mutable = structuredClone(fixtures[2])
  const last = open(mutable)
  mutable.visits[0].answers.exercise_days.value = 7
  last.one('[data-mode="text"]').click()
  last.one('[data-stop="0"]').click()
  check(last.one('tbody td').textContent === '0 days a week','Source mutation changed snapshot')
  stale.push(last)
  for (const invalid of [{...fixtures[0],version:'2.0.0'}, {...fixtures[0],identity:'extra'}, body]) {
    let rejected = false
    try { api.mount(root,invalid) } catch (err) { rejected = err instanceof TypeError }
    check(rejected,'Invalid snapshot accepted')
    check(!root.querySelector('.dm-mount'),'Invalid replacement left earlier answers visible')
  }
  last.dispose()
  await frame()
  removed()
  check(root.innerHTML==='<p>Host content</p>','Host content changed')
  await new Promise(resolve=>setTimeout(resolve,1600))
  removed()
  return {cells,mounts:stale.length,localStorage:localStorage.length,sessionStorage:sessionStorage.length,
    databases:(await indexedDB.databases()).length,caches:(await caches.keys()).length}
}

async function run() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']})
  try {
    const context = await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:880}})
    const url = 'https://rehearsal.invalid/'
    const errors = []
    let initial = true
    await context.route('**/*', route => {
      if (initial && route.request().url() === url) {
        initial = false
        return route.fulfill({contentType:'text/html',body:'<!doctype html><main><p>Host content</p></main>',
          headers:{'Content-Security-Policy':"default-src 'none'; script-src blob:; style-src 'self'; font-src data:; img-src data:; connect-src 'none'"}})
      }
      errors.push('Unexpected network request')
      return route.abort()
    })
    const page = await context.newPage()
    page.on('pageerror',err=>errors.push(err.message))
    page.on('console',msg=>{if(msg.type()==='error') errors.push(msg.text().slice(0,180))})
    page.on('websocket',()=>errors.push('Unexpected socket'))
    await page.goto(url)
    await context.setOffline(true)
    const result = await page.evaluate(exercise,{moduleSource,fixtures,body:JSON.parse(read('site/examples/body.json'))})
    assert.deepEqual(result,{cells:130,mounts:6,localStorage:0,sessionStorage:0,databases:0,caches:0})
    assert.deepEqual(await context.cookies(),[])
    assert.deepEqual(errors,[])
    console.log(JSON.stringify({chromium:browser.version(),sha256:digest(moduleSource),...result,requests:0,cookies:0}))
  } finally {
    await browser.close()
  }
}
run().catch(err=>{console.error(err);process.exitCode=1})
