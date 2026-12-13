'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const path=join(__dirname,'../../site/designs/feedback')
const read=file=>fs.readFileSync(join(path,file),'utf8')
const health=read('index.html').includes('>Health check</span>')
const envelope=()=>import(pathToFileURL(join(path,'envelope.mjs')).href)

test('Feedback is isolated, with no storage, network or account code',()=>{
 assert.match(read('index.html'),/connect-src 'none'/)
 for(const name of ['index.html','feedback.mjs','envelope.mjs']){
  assert.doesNotMatch(read(name),/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|sessionStorage|localStorage|indexedDB|innerHTML|document\.cookie)\b/)
 }
 assert.match(read('../lab/common.js'),/target="_blank" rel="noopener noreferrer" aria-label="Feedback/)
 assert.match(read('../lab/packs.js'),/feedback\(i,d.theme,true\)/)
})

test('Real module handles preview, literal text, consent reset, and sealing with no URL leakage',async()=>{
 const nodes={}
 const el=id=>nodes[id]??={textContent:'',querySelector:el,append(){},focus(){},click(){return this.onclick()}}
 el('span').textContent=health?'Health check':'App data lab'
 el('note').value=' '
 el('topic').value='Idea'
 global.document={documentElement:{dataset:{}},getElementById:el,querySelector:s=>s==='.sws-version'?{textContent:'v0.test'}:el('topic')}
 global.location={search:'?design=2&theme=ink&email=never&note=discard'}
 try{
  await import(pathToFileURL(join(path,'feedback.mjs')).href)
  assert.equal(el('theme').textContent,'High contrast')
  assert.equal(el('design').textContent,health?'Journal':'Guided run')
  assert.equal(el('back').href,'../lab/?design=2&theme=ink')
  assert.equal(el('version').textContent,'v0.test')
  el('review').click()
  assert.ok(el('alert').textContent)
  el('note').value='A 🤝 <button> & B'
  el('review').click()
  assert.equal(el('quote').textContent,el('note').value)
  el('identity').checked=true
  el('edit').click()
  el('review').click()
  assert.equal(el('identity').checked,false)
  await el('seal').click()
  assert.equal(el('result').hidden,false)
  assert.equal(JSON.parse(atob(el('sample').textContent)).v,2)
  el('again').click()
  assert.equal(el('sample').textContent,'')
  assert.equal(el('note').value,'A 🤝 <button> & B')
 }finally{delete global.document;delete global.location}
})

test('Only the test recipient opens the envelope. Changed ciphertext fails authentication.',async()=>{
 const {seal}=await envelope()
 const key=()=>crypto.subtle.generateKey({name:'RSA-OAEP',hash:'SHA-256',modulusLength:2048,publicExponent:new Uint8Array([1,0,1])},false,['encrypt','decrypt'])
 const [recipient,other]=await Promise.all([key(),key()])
 const data='Unicode ☀ '+ 'a'.repeat(1200)
 const enc=await seal(recipient.publicKey,data)
 assert.notEqual(enc,await seal(recipient.publicKey,data))
 const {v,w,i,c}=JSON.parse(atob(enc))
 assert.equal(v,2)
 const raw=k=>crypto.subtle.decrypt({name:'RSA-OAEP'},k,Buffer.from(w,'base64'))
 await assert.rejects(raw(other.privateKey))
 const aes=await crypto.subtle.importKey('raw',await raw(recipient.privateKey),'AES-GCM',false,['decrypt'])
 const body=Buffer.from(c,'base64')
 const decrypt=()=>crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(i,'base64')},aes,body)
 assert.equal(new TextDecoder().decode(await decrypt()),data)
 body[0]^=1
 await assert.rejects(decrypt())
})
