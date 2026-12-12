const test=require('node:test')
const assert=require('node:assert/strict')

test('Sign-in forwards the credential once to the verifier. A missing credential fails closed.',async()=>{
 const {googleButton}=await import('./delivery.mjs')
 let options,verified=0,failed=0
 const gis={initialize(o){options=o},renderButton(){}}
 const run=()=>googleButton(gis,{},'test','one-time',async c=>{verified++;assert.equal(c,'synthetic')},()=>{},()=>failed++)
 run()
 assert.equal(options.auto_select,false)
 await options.callback({})
 assert.equal(failed,1)
 run()
 await options.callback({credential:'synthetic'})
 await options.callback({credential:'synthetic'})
 assert.equal(verified,1)
})

test('SGit write contains only the double encoded envelope and lane token. No silent retries.',async()=>{
 const {prepare}=await import('./delivery.mjs')
 const pair=await crypto.subtle.generateKey({name:'RSA-OAEP',hash:'SHA-256',modulusLength:3072,publicExponent:new Uint8Array([1,0,1])},false,['encrypt','decrypt'])
 const der=await crypto.subtle.exportKey('spki',pair.publicKey)
 const config={host:'https://test.invalid',vault_id:'design',append_token:'example',
  publicDer:Buffer.from(der).toString('base64'),fingerprint:Buffer.from(await crypto.subtle.digest('SHA-256',der)).toString('hex')}
 const input={product:'Test',design:'One',view:'Demo',theme:'Ink',version:'v0',topic:'Idea',note:'example only',answers:['never']}
 await assert.rejects(prepare(input,{...config,fingerprint:'wrong'}),/mismatch/)
 const draft=await prepare(input,config)
 const proof={hash:draft.hash,email:'sam@example.invalid',receipt:'test-proof',credential:'never'}
 let calls=0
 const stub=async(url,options)=>{
  calls++
  assert.equal(url,'https://test.invalid/api/vault/append/write/design')
  assert.equal(options.credentials,'omit')
  const body=JSON.parse(options.body)
  assert.deepEqual(Object.keys(body),['append_token','payload'])
  const {v,w,i,c}=JSON.parse(atob(atob(body.payload)))
  assert.equal(v,2)
  const key=await crypto.subtle.decrypt({name:'RSA-OAEP'},pair.privateKey,Buffer.from(w,'base64'))
  const aes=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['decrypt'])
  const plain=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(i,'base64')},aes,Buffer.from(c,'base64')))
  assert.equal(JSON.parse(plain).email,proof.email)
  assert.ok(!plain.includes('never'))
  assert.equal(JSON.parse(plain).content,draft.content)
  return {ok:true,status:200}
 }
 await assert.rejects(draft.submit(proof,'',stub),/Confirm/)
 await assert.rejects(draft.submit({...proof,hash:'stale'},proof.email,stub),/Confirm/)
 assert.equal(calls,0)
 await draft.submit(proof,proof.email,stub)
 await assert.rejects(draft.submit(proof,proof.email,stub),/attempted/)
 assert.equal(calls,1)
 const next=await prepare(input,config)
 await assert.rejects(next.submit({...proof,hash:next.hash},proof.email,async()=>({ok:false,status:507})),/full/)
})
