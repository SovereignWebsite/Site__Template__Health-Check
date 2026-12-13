// Run against the release build with node tests/accessibility.cjs.
// Chromium is local. No web service, extension or live participant data is used.
const {chromium} = require('playwright')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const assert = require('node:assert/strict')
const {existsSync} = require('node:fs')
const {createHash} = require('node:crypto')

const file = path.resolve(__dirname, '../site/index.html')
const modes = ['human','hologram','graph','timeline','observatory','text']
const dimensions = [[320,720],[390,844],[683,430],[768,1024],[1366,860]]
const failures = []
const reviews = new Map()
const incomplete = new Map()
let scans = 0, widths = 0

function luminance(hex) {
  return hex.slice(1).match(/../g).reduce((sum,pair,i) => {
    const x = parseInt(pair,16) / 255
    return sum + [.2126,.7152,.0722][i] * (x <= .04045 ? x / 12.92 : ((x+.055) / 1.055)**2.4)
  },0)
}

async function tokens() {
  const {themes,palette,colourSections} = await import('../site/viewer/palettes.js')
  const sections = ['Body map','Sleep','Activity','Food and drink','Habits','Wellbeing'].map(name => ({name}))
  for (const theme of Object.keys(themes)) {
    const p = palette(theme)
    const text = [p.ink,p.soft,p.accent,p.warm,...colourSections(sections,p).map(s => s.color)]
    const ratios = [p.background,p.panel].flatMap(surface => text.map(fg => {
      const [a,b] = [luminance(fg),luminance(surface)].sort((a,b) => a-b)
      return (b+.05)/(a+.05)
    }))
    assert(Math.min(...ratios) >= 4.5,theme + ' text on a solid surface')
    console.log(theme, ratios.length, 'solid colour pairs. Minimum', Math.min(...ratios).toFixed(2))
  }
}

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

async function inspect(page, tag, runAxe) {
  await settle(page)
  const result = await page.evaluate(async scan => {
    const html = document.documentElement
    const root = document.querySelector('.dm-mount').shadowRoot
    const host = root.host
    const layout = {
      viewport:html.clientWidth, document:html.scrollWidth,
      body:document.body.scrollWidth, component:host.scrollWidth
    }
    const animations = document.getAnimations().filter(a => a.playState === 'running' &&
      a.effect.getTiming().iterations === Infinity).length
    const controls = [...root.querySelectorAll('button,input,select,a[href]')].filter(el =>
      el.getClientRects().length && el.tabIndex>=0 && !el.disabled && getComputedStyle(el).visibility!=='hidden')
    const small = controls.filter(el => {
      const rect = el.getBoundingClientRect()
      return rect.width < 23.99 || rect.height < 23.99
    }).map(el => el.getAttribute('aria-label') || el.textContent.trim() || el.name || el.className)
    if (!scan) return {layout,animations,small}
    const results = await window.axe.run(document,{resultTypes:['violations','incomplete','passes']})
    return {layout,animations,small,
      passedButtons:results.passes.find(v => v.id==='button-name')?.nodes.length || 0,
      violations:results.violations.map(v => ({
        id:v.id, impact:v.impact, count:v.nodes.length, first:v.nodes[0].target, reason:v.nodes[0].failureSummary
      })),
      incomplete:results.incomplete.map(v => v.id)
    }
  },runAxe)
  widths++
  const {layout} = result
  if (Math.max(layout.document,layout.body,layout.component)>layout.viewport+1)
    failures.push({tag,layout})
  if (result.animations) failures.push({tag,animations:result.animations})
  if (result.small.length) reviews.set('Small controls '+tag, result.small.join(', '))
  if (!runAxe) return
  scans++
  if (!result.passedButtons) failures.push({tag,problem:'axe did not detect named controls in the shadow DOM'})
  for (const issue of result.violations) failures.push({tag,...issue})
  for (const id of result.incomplete) incomplete.set(id,(incomplete.get(id)||0)+1)
}

const studio = '[data-action="studio"]'
const modeSelector = mode => '.toolbar button[data-mode="'+mode+'"]'
async function chooseMode(page,mode) {
  const button = page.locator(modeSelector(mode)).filter({visible:true}).first()
  await button.press('Enter')
  await settle(page)
}

async function theme(page,name) {
  await page.locator(studio).filter({visible:true}).first().press('Enter')
  await page.locator('dialog[open] button[data-theme="'+name+'"]').press('Enter')
  if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape')
  await settle(page)
}

async function textEquivalent(page) {
  const {questions,visits} = require('../site/examples/body.json')
  const expected = (q,a) => {
    if (a.state !== 'value') return a.state==='withheld'?'Withheld':'Missing'
    if (q.type==='scale') return a.value + ' / ' + q.max
    if (q.type==='boolean') return a.value?'Yes':'No'
    if (q.type==='choice') return q.options.find(o => o.value===a.value).label
    return (a.value.toLocaleString('en-GB') + ' ' + q.unit).trim()
  }
  const stop = page.locator('button[data-stop][aria-pressed=true]')
  for (const [i,v] of visits.entries()) {
    await stop.press(i===0?'Home':'ArrowRight')
    assert.equal(await stop.getAttribute('aria-label'),v.label,'keyboard transport')
    const cells = await page.locator('.textview tbody tr').evaluateAll(rows =>
      rows.map(tr => [...tr.cells].map(cell => cell.textContent.trim())))
    assert.deepEqual(cells,questions.map(q=>[q.text,expected(q,v.answers[q.id]),
      ...(i>0?[expected(q,visits[i-1].answers[q.id])]:[])]),v.label+' text equivalent')
  }
  console.log('Checked',questions.length*visits.length,'fictional reports and their available comparisons.')
}

async function keyboard(page) {
  for (const action of ['studio','help']) {
    const open = page.locator('[data-action="'+action+'"]').filter({visible:true}).first()
    await open.press('Enter')
    const dialog = page.locator('dialog[open]')
    await dialog.waitFor()
    assert(await dialog.evaluate(el => el.contains(el.getRootNode().activeElement)), action+' did not take focus')
    await page.keyboard.press('Tab')
    // With only a Close button, native dialog traversal can briefly visit
    // browser chrome before cycling back to the dialog.
    if (await page.evaluate(() => document.activeElement===document.body)) await page.keyboard.press('Tab')
    assert(await dialog.evaluate(el => el.contains(el.getRootNode().activeElement)), action+' lost focus')
    await inspect(page,action+' dialog',true)
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    assert(await open.evaluate(el => el===el.getRootNode().activeElement),action+' did not restore focus')
  }
  const canvas = page.locator('canvas[tabindex="0"]').filter({visible:true}).first()
  assert.match(await canvas.getAttribute('aria-label'),/zoom/i)
  await canvas.focus()
  const anchor = page.locator('.anchor.selected').first()
  const position = async () => {
    await settle(page)
    return anchor.evaluate(a=>a.style.transform)
  }
  const initial = await position()
  await canvas.press('ArrowRight')
  assert.notEqual(await position(),initial,'keyboard rotation')
  await canvas.press('Home')
  assert.equal(await position(),initial,'reset after rotation')
  await canvas.press('=')
  assert.notEqual(await position(),initial,'keyboard zoom')
  await canvas.press('Home')
  assert.equal(await position(),initial,'reset after zoom')
  await page.keyboard.press('Tab')
  assert(await canvas.evaluate(el=>el.getRootNode().activeElement!==el),'canvas keyboard trap')
  await chooseMode(page,'hologram')
  const hash = async () => createHash('sha256').update(await canvas.screenshot()).digest('hex')
  const before = await hash()
  await page.waitForTimeout(400)
  assert.equal(await hash(),before,'hologram moves at rest despite reduced motion')
  await chooseMode(page,'timeline')
  const current = page.locator('.dh-entry[aria-pressed=true]')
  await current.press('Home')
  await settle(page)
  assert.match(await current.getAttribute('aria-label'),/^Visit 1\./)
  assert(await current.evaluate(el=>el===el.getRootNode().activeElement),'lost selected visit focus')
  await page.keyboard.press('ArrowRight')
  await settle(page)
  assert.match(await current.getAttribute('aria-label'),/^Visit 2\./)
  assert(await current.evaluate(el=>el===el.getRootNode().activeElement),'arrow focus should stay with selected visit')
  await page.keyboard.press('ArrowRight')
  await settle(page)
  assert.match(await current.getAttribute('aria-label'),/^Visit 3\./)
  await page.keyboard.press('End')
  await settle(page)
  assert.match(await current.getAttribute('aria-label'),/^Visit 8\./)
  assert.match(await page.locator('.dh-entry').nth(3).getAttribute('aria-label'),/Missing/)
  await chooseMode(page,'text')
  assert.equal(await page.locator('canvas:visible').count(),0,'text mode still displays a canvas')
  await textEquivalent(page)
  console.log('Keyboard controls, modal focus, timeline states, text mode and reduced-motion capture passed.')
}

// Optional, slower check for text drawn over WebGL or blended surfaces that
// axe cannot assess. Hide only text paint for the capture. Sample six positions
// in each unclipped text run against its actual backing, without saving images.
async function sampleText(page, tag) {
  await page.evaluate(() => window.scrollTo(0,0))
  await settle(page)
  const png=(await page.screenshot({style:'* { -webkit-text-fill-color: transparent !important; text-shadow:none !important; }',fullPage:true})).toString('base64')
  const vals = await page.evaluate(async data=>{
    const root=document.querySelector('.dm-mount').shadowRoot
    const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),ch=>ch.charCodeAt(0))],{type:'image/png'}))
    const w=bitmap.width, h=bitmap.height, ctx=new OffscreenCanvas(w,h).getContext('2d')
    ctx.drawImage(bitmap,0,0); bitmap.close()
    const image=ctx.getImageData(0,0,w,h).data
    const rgb=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true})
    const lum=values=>values.slice(0,3).reduce((acc,b,i)=>{const n=b/255;return acc+[.2126,.7152,.0722][i]*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4)},0)
    const tw=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
    const rs=[]
    for(let t=tw.nextNode();t;t=tw.nextNode()){
      const el=t.parentElement
      if(!t.data.trim()||!el||el.closest('option,style,script,button:disabled,[hidden]')||!el.getClientRects().length)continue
      const style=getComputedStyle(el)
      if(style.visibility!=='visible')continue
      let opacity=1, left=0,right=w,top=0,bottom=h
      for(let p=el;p;p=p.parentElement){
        const s=getComputedStyle(p),r=p.getBoundingClientRect()
        opacity*=Number(s.opacity)
        if(s.overflowX!=='visible'){left=Math.max(left,r.left);right=Math.min(right,r.right)}
        if(s.overflowY!=='visible'){top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom)}
      }
      if(opacity<.1)continue
      rgb.clearRect(0,0,1,1);rgb.fillStyle=style.color;rgb.fillRect(0,0,1,1)
      const fg=[...rgb.getImageData(0,0,1,1).data]
      const range=document.createRange();range.selectNodeContents(t)
      let worst=22
      for(const r of range.getClientRects())for(const u of [.12,.5,.88])for(const v of [.30,.6]){
        const x=Math.floor(r.left+r.width*u),y=Math.floor(r.top+r.height*v)
        if(x<left||x>=right||y<top||y>=bottom)continue
        const k=(y*w+x)*4, bg=[...image.slice(k,k+3)]
        const l1=lum(bg),l2=lum(fg.map((v,i)=>bg[i]+(v-bg[i])*fg[3]/255*opacity))
        worst=Math.min(worst,(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05))
      }
      const threshold=parseFloat(style.fontSize)>=24||parseFloat(style.fontSize)>=18.667&&Number(style.fontWeight)>=700?3:4.5
      if(worst<22)rs.push({label:t.data.trim().slice(0,70),ratio:worst,threshold})
    }
    return rs
  },png)
  for (const {label,ratio,threshold} of vals) {
    if (ratio < threshold) failures.push({tag,label,ratio,threshold})
  }
  console.log(tag,vals.length,'text runs. Minimum sampled contrast',
    Math.min(...vals.map(v => v.ratio)).toFixed(2))
}

async function main() {
  await tokens()
  assert(existsSync(file),'Build the demo first with npm run build')
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--enable-unsafe-swiftshader']})
  try {
    const page = await browser.newPage({viewport:{width:1366,height:860},reducedMotion:'reduce'})
    page.setDefaultTimeout(5000)
    await page.route(/^https?:/, route => {
      failures.push('Unexpected network request')
      return route.abort()
    })
    page.on('pageerror', err => failures.push(err.message))
    await page.addInitScript({path:require.resolve('axe-core/axe.min.js')})
    console.log('Chromium',browser.version(),'axe-core',require('axe-core').version)
    await page.goto(pathToFileURL(file).href)
    await page.locator('.dm-mount').waitFor({state:'attached'})
    await settle(page)
    assert.equal(await page.locator('h1').count(),1,'one page heading')
    assert.equal(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),true)
    try { await keyboard(page) } catch (e) {
      failures.push(e.message)
      console.error(e.message)
      await page.reload()
    }
    for (const [width,height] of dimensions) {
      await page.setViewportSize({width,height})
      const audit = width===390 || width===1366
      const pixels = process.env.CHECK_PIXELS==='1' && audit
      const palettes = (width===1366 || pixels)?['Midnight','Clay','Carbon','Lagoon','Lilac']:audit?['Midnight','Clay']:['Midnight']
      for (const name of palettes) {
        await theme(page,name)
        for (const mode of modes) {
          await chooseMode(page,mode)
          const tag=[width,name,mode].join(' ')
          await inspect(page,tag,audit)
          if (pixels) await sampleText(page,tag)
        }
        console.log('Checked',width+'×'+height,name,modes.length,'views')
      }
    }
  } finally {
    await browser.close()
    console.log(scans,'axe scans.',widths,'layout checks.')
    console.log('Review incomplete axe rules', Object.fromEntries(incomplete))
    for (const [k,v] of [...reviews].slice(0,6)) console.log(k,v)
    if (failures.length) {
      console.log('Failures',failures.length,JSON.stringify(failures.slice(0,16),null,2))
      process.exitCode = 1
    }
  }
}
main().catch(e => {console.error(e);process.exitCode=1})
