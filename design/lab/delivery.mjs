// Integration candidate for the Google cell. No production endpoints or credentials.
// This module is outside site/. Public settings must come from reviewed source.
import {seal} from '../../site/designs/feedback/envelope.mjs'

const bytes=s=>new TextEncoder().encode(s)
const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
 b=>b.toString(16).padStart(2,'0')).join('')
const required=(value,label)=>{
 if(!value)throw Error(label)
 return value
}

// Call from the dedicated sign-in route, after the user asks to sign in.
// A server must validate the credential. Never read an email out of a client JWT.
export function googleButton(gis,container,clientId,nonce,verify,ready,failed){
 required(clientId&&nonce,'Identity settings unavailable')
 let used=false
 gis.initialize({client_id:clientId,nonce,auto_select:false,ux_mode:'popup',
  callback:async result=>{
   if(used)return
   used=true
   try{ready(await verify(required(result?.credential,'No ID token')))}
   catch{failed('Could not verify this account. Sign in again.')}
  }})
 gis.renderButton(container,{type:'standard',text:'signin_with',size:'large'})
}

export async function prepare(note,config){
 const {product,design,view,theme,version,topic}=note
 const text=note.note.trim()
 required(text.length>0&&text.length<=1200,'Invalid note')
 for(const value of [product,design,view,theme,version,topic])
  required(typeof value==='string'&&value.trim()&&value.length<=120,'Invalid context')
 const {host,vault_id,append_token,publicDer,fingerprint}=config
 required(new URL(host).protocol==='https:'&&new URL(host).origin===host,'Invalid origin')
 required(/^[a-z0-9_-]{1,128}$/i.test(vault_id)&&append_token,'Missing lane')
 const der=Uint8Array.from(atob(publicDer),v=>v.charCodeAt(0))
 required(await digest(der)===fingerprint,'Recipient key mismatch')
 const pub=await crypto.subtle.importKey('spki',der,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt'])
 required(pub.algorithm.modulusLength>=3072,'Recipient key too small')
 const content=JSON.stringify({type:'design.note/v1',id:crypto.randomUUID(),recipient:'cg-1.design@dinis',
  fingerprint,vault_id,product,design,view,theme,version,topic,note:text})
 const hash=await digest(bytes(content))
 // A trusted verifier signs {hash, email, ...}. The drain independently verifies its signature.
 // User-visible address must match the one in that receipt. Discard this object on any edit.
 let attempted=false
 return Object.freeze({content,hash,async submit(proof,confirmedEmail,transport){
  required(!attempted,'Already attempted')
  required(proof?.hash===hash&&proof.receipt&&proof.email&&proof.email===confirmedEmail,'Confirm the verified email for this note')
  attempted=true
  const encrypted=await seal(pub,JSON.stringify({content,receipt:proof.receipt,email:confirmedEmail}))
  const response=await transport(host+'/api/vault/append/write/'+vault_id,{
   method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({append_token,payload:btoa(encrypted)})
  })
  if(!response.ok)throw Error(({404:'Lane unavailable',413:'Note too large',429:'Please wait',507:'Inbox full'})[response.status]||'Delivery unconfirmed')
  return 'Appended. Verification pending.'
 }})
}
