// Offline stage benchmark. Run with node tests/performance.cjs after npm ci.
// Set CHROMIUM_PATH for an existing Chromium, PERF_SAMPLES for a longer run.
const {chromium} = require('playwright')
const {build} = require('esbuild')
const path = require('node:path')
const assert = require('node:assert/strict')

const profiles = [
  {name:'desktop', viewport:{width:1440,height:900}, width:880, height:680, dpr:1},
  {name:'tablet-sized', viewport:{width:820,height:1180}, width:760, height:640, dpr:2}
]
const samples = Number(process.env.PERF_SAMPLES ?? 12)
assert.ok(Number.isInteger(samples) && samples >= 3 && samples <= 300)

async function measure({width,height,samples}) {
  const {Scene,makeStage,validate,sample,sectionList,regions,historyView,palette,colourSections} = window.instrument
  const data=validate(sample,{demo:true})
  const root=document.querySelector('main')
  root.style.cssText='position:relative;overflow:hidden;width:'+width+'px;height:'+height+'px'
  const css=document.createElement('style')
  css.textContent='main>canvas{width:100%;height:100%;display:block} .overlay,.anchor{position:absolute;left:0;top:0} .annotation{white-space:nowrap}'
  document.head.append(css)
  const colors=palette('Midnight')
  const last=data.visits.length-1
  const settings=(mode,visit)=>({
    mode,colors,questions:data.questions,visit:data.visits[visit],active:0,question:0,
    sections:colourSections(sectionList(data,visit),colors),
    motion:false,local:mode==='human'||mode==='hologram'
  })
  const frame=()=>new Promise(done=>requestAnimationFrame(done))
  const check=(ok,msg)=>{if(!ok)throw Error(msg)}
  const median=values=>{
    const a=values.slice().sort((x,y)=>x-y)
    const i=Math.floor(a.length/2)
    return Math.round((a.length%2?a[i]:(a[i-1]+a[i])/2)*10)/10
  }
  // Three's scene callbacks run inside a render, before presentation.
  // Instrument this isolated page only. Never put synchronous reads in the viewer.
  let started=0, lastDraw, count=0, renderer
  const pixel=new Uint8Array(4)
  Scene.prototype.onBeforeRender=()=>{started=performance.now()}
  Scene.prototype.onAfterRender=gpu=>{
    renderer=gpu
    const gl=gpu.getContext()
    const {drawingBufferWidth:w,drawingBufferHeight:h}=gl
    const submitted=performance.now()
    gl.readPixels(w>>1,h>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    const complete=performance.now()
    const {calls,triangles,points,lines}=gpu.info.render
    check(gl.getError()===gl.NO_ERROR,'WebGL error')
    check(w*h<=1600000 && w>0 && h>0,'Unexpected drawing buffer size')
    lastDraw={calls,triangles,points,lines,w,h,geometries:gpu.info.memory.geometries,
      textures:gpu.info.memory.textures,programs:gpu.info.programs.length,
      submit:submitted-started,readback:complete-started}
    count++
  }
  const awaitDraw=async change=>{
    const before=count
    const t=performance.now()
    change()
    const js=performance.now()-t
    for(let i=0;count===before && i<90;i++)await frame()
    check(count>before,'Renderer did not respond')
    return {...lastDraw,js}
  }
  const t=performance.now()
  const stage=makeStage(root,()=>{},()=>{},()=>{})
  check(stage,'WebGL 2 is required for this benchmark')
  const setupMs=Math.round(performance.now()-t)
  const results=[]
  for(const mode of ['human','hologram','graph','observatory']){
    const entering=performance.now()
    const current=settings(mode,last)
    const cold=await awaitDraw(()=>stage.update(current))
    const firstMs=Math.round(performance.now()-entering)
    await frame()
    await frame()
    const counter=count
    for(let i=0;i<5;i++)await frame()
    check(count===counter,'Drew while idle with motion off')
    const draws=[]
    for(let i=0;i<samples+2;i++){
      const draw=await awaitDraw(()=>stage.orbit.rotate(i%2?.025:-.025,0))
      if(i>=2)draws.push(draw)
    }
    stage.pause(true)
    stage.orbit.reset()
    await frame()
    await frame()
    check(count===counter+draws.length+2,'Still rendering while paused')
    await awaitDraw(()=>stage.pause(false))
    const visitUpdates=[]
    for (const index of [0,last,0,last]){
      const next=settings(mode,index)
      const draw=await awaitDraw(()=>stage.update(next))
      visitUpdates.push(draw.js)
      if(index===last) {
        for(const key of ['geometries','programs','textures']){
          check(draw[key]===cold[key],mode+' resource growth in '+key+' '+cold[key]+' -> '+draw[key])
        }
      }
    }
    const {w,h,calls,triangles,points,lines,geometries,textures,programs}=cold
    check(calls>0 && triangles>0,'No draw calls in '+mode)
    check(calls<=45 && triangles<=65000 && points<=26000 && lines<=12000,'Exceeded scene budget in '+mode)
    results.push({mode,w,h,calls,triangles,points,lines,geometries,textures,programs,firstMs,
      submitMs:median(draws.map(d=>d.submit)),readbackMs:median(draws.map(d=>d.readback)),updateMs:median(visitUpdates)})
  }
  stage.dispose()
  await frame()
  const after=count
  await frame()
  check(!root.childElementCount && after===count,'Stage still mounted after disposal')
  check(renderer.info.memory.geometries===0 && renderer.info.memory.textures===0,'Resident stage assets after disposal')
  let firstTimeline=0, bytes=0
  const timelineTimes=[]
  for(let i=0;i<=samples;i++){
    const start=performance.now()
    const dispose=historyView({root,projection:data,question:0,visit:i%2?0:last,baseline:1,colors,selectVisit:()=>{},regions})
    const canvases=[...root.querySelectorAll('canvas')]
    check(canvases.length===data.visits.length,'Unexpected timeline thumbnail count')
    root.getBoundingClientRect()
    const elapsed=performance.now()-start
    if(!i){
      firstTimeline=Math.round(elapsed)
      bytes=canvases.reduce((total,c)=>total+c.width*c.height*4,0)
    }else timelineTimes.push(elapsed)
    dispose()
    check(root.childElementCount===0,'Timeline did not unmount')
  }
  // Stress the timeline at both ends of an ordinal history. No fabricated dates.
  const series=validate({...data,visits:Array.from({length:260},(_,i)=>({
    label:'Visit '+(i+1),answers:data.visits[i%data.visits.length].answers
  }))},{demo:true})
  const t0=performance.now()
  const unmount=historyView({root,projection:series,question:0,visit:259,baseline:0,colors,selectVisit:()=>{},regions})
  const canvases=[...root.querySelectorAll('canvas')]
  const strip=root.querySelector('.dh-strip')
  check(canvases.length===260 && strip.scrollWidth>strip.clientWidth,'Expected a scrollable 260-visit history')
  const layoutMs=Math.round(performance.now()-t0)
  const painted=async (from,to)=>{
    for(let i=0;i<30;i++){
      await frame()
      if(canvases[to].width && !canvases[from].width) {
        const active=canvases.filter(c=>c.width>0).length
        check(active<=20,'Retained too many thumbnails')
        return active
      }
    }
    throw Error('Timeline did not update visible thumbnails')
  }
  const atEnd=await painted(0,259)
  strip.scrollLeft=0
  const atStart=await painted(259,0)
  unmount()
  check(!root.childElementCount,'Long timeline failed to unmount')
  return {setupMs,results,timeline:{firstMs:firstTimeline,updateMs:median(timelineTimes),canvasBytes:bytes},
    longTimeline:{visits:260,layoutMs,atEnd,atStart}}
}

async function main(){
  const result=await build({
    stdin:{contents:`
      import {Scene} from 'three'
      import {makeStage,regions} from './site/viewer/stage.js'
      import {historyView} from './site/viewer/history.js'
      import {palette,colourSections} from './site/viewer/palettes.js'
      import {validate,sectionList} from './site/viewer/projection.js'
      import sample from './site/examples/body.json'
      window.instrument={Scene,makeStage,regions,historyView,validate,sectionList,sample,palette,colourSections}
    `,resolveDir:path.resolve(__dirname,'..')},
    write:false,bundle:true,minify:true,format:'iife'
  })
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  try {
    const output={chromium:browser.version(),samples,profiles:[]}
    for (const profile of profiles) {
      const errors=[]
      const page=await browser.newPage({viewport:profile.viewport,deviceScaleFactor:profile.dpr,offline:true,serviceWorkers:'block'})
      page.on('pageerror',e=>errors.push(e.message))
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
      await page.route('**/*',route=>{errors.push('Unexpected request');return route.abort()})
      await page.setContent('<!doctype html><title>Digital Me benchmark</title><main></main>')
      await page.addScriptTag({content:result.outputFiles[0].text})
      const metrics=await page.evaluate(measure,{...profile,samples})
      assert.deepEqual(errors,[])
      output.profiles.push({...profile,...metrics})
      await page.close()
    }
    console.log(JSON.stringify(output,null,2))
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
