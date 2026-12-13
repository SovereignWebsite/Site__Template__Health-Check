// Execute the pinned host's iframe shell, port handshake and receiver in Chromium.
// The only replacement in this in-memory rehearsal is the independent renderer.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto')
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const base='https://self-report.invalid/'
const source=process.env.DIGITAL_ME_HOST
assert(source,'Set DIGITAL_ME_HOST to the Health Check checkout at da9cfca5cc4d85852baba0f541709868c73c5e71')
const read=p=>fs.readFileSync(path.resolve(source,p),'utf8')
const host=read('site/js/digital-me.mjs').replace(/^export \{.*\} from .*;$/gm,'').replace('export function portrait','function portrait')
const viewer=fs.readFileSync(path.join(__dirname,'../dist/digital-me-viewer.js'),'utf8')
const files=new Map([
 ['visit/', ['text/html','<!doctype html><main></main><script src="../host.js"></script>']],
 ['host.js',['application/javascript',host]],
 ['js/digital-me-viewer.js',['application/javascript',viewer]],
 ['js/digital-me-receiver.js',['application/javascript',read('site/js/digital-me-receiver.js')]],
 ['assets/digital-me-viewer.css',['text/css',read('site/assets/digital-me-viewer.css')]]
])
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']})
 try{
  const page=await browser.newPage({viewport:{width:1190,height:900}})
  page.setDefaultTimeout(7000)
  const errors=[],served=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,170))})
  await page.route('**/*',r=>{
    const url=r.request().url(),key=url.slice(base.length)
    if(!url.startsWith(base)||!files.has(key)){errors.push('Unapproved request');return r.abort()}
    const [contentType,body]=files.get(key)
    served.push(key)
    return r.fulfill({body,contentType})
  })
  await page.goto(base+'visit/')
  for(const [file,width] of [['gaps',1180],['four-visits',390]]){
    await page.setViewportSize({width,height:900})
    const data=JSON.parse(read('docs/digital-me/examples/'+file+'.json'))
    await page.evaluate(projection=>{
       window.sample=portrait(document,projection)
       sample.frame.style.cssText='display:block;width:100%;border:0'
       document.querySelector('main').append(sample.frame)
    },data)
    const inner=page.frameLocator('iframe')
    await inner.locator('.reading strong').waitFor()
    assert.equal(await inner.locator('.pin').count(),0)
    assert.equal(await inner.locator('[data-action=edit]').count(),0)
    for(const mode of ['human','hologram','graph','observatory','timeline','text']){
      await inner.locator('.toolbar [data-mode="'+mode+'"]').click()
      await inner.locator('.shell[data-mode="'+mode+'"]').waitFor()
    }
    assert.equal(await inner.locator('tbody tr').count(),18)
    const boundary=await inner.locator('.dm-mount').evaluate(el=>{
      let host=false,store=false
      try{host=!!parent.document}catch{}
      try{store=!!localStorage}catch{}
      return {host,store,origin:globalThis.origin,overflow:document.documentElement.scrollWidth>innerWidth}
    })
    assert.deepEqual(boundary,{host:false,store:false,origin:'null',overflow:false})
    await page.waitForTimeout(180)
    const h=Number(await page.locator('iframe').getAttribute('height'))
    await page.waitForTimeout(300)
    assert(h>320&&h<2500&&h===Number(await page.locator('iframe').getAttribute('height')),'Frame height unstable')
    await page.evaluate(()=>sample.dispose())
    assert.equal(await page.locator('iframe').count(),0)
    console.log(file,width,'opaque sandbox, stable height',h,'and all six views passed')
  }
  assert.deepEqual(errors,[])
  console.log('Only local test assets, requests served:',served.length,'external: 0')
  console.log('Classic script SHA-256',crypto.createHash('sha256').update(viewer).digest('hex'))
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
