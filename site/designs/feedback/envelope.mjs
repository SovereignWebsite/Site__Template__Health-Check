// SGit v2. Same envelope as SGit-AI__Website__Web-Summit/assets/feedback.js.
const algorithm={name:'RSA-OAEP',hash:'SHA-256'}
const bytes=text=>new TextEncoder().encode(text)
const base64=buffer=>btoa(String.fromCharCode(...new Uint8Array(buffer)))
const decode=str=>Uint8Array.from(atob(str),c=>c.charCodeAt(0))

export async function seal(publicKey,text){
 const aes=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt'])
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const c=await crypto.subtle.encrypt({name:'AES-GCM',iv,tagLength:128},aes,bytes(text))
 const w=await crypto.subtle.encrypt(algorithm,publicKey,await crypto.subtle.exportKey('raw',aes))
 return btoa(JSON.stringify({v:2,w:base64(w),i:base64(iv),c:base64(c)}))
}

// Rehearse an entire round trip in memory. This key has no access to any vault.
export async function rehearsal(text){
 const pair=await crypto.subtle.generateKey({...algorithm,modulusLength:2048,publicExponent:new Uint8Array([1,0,1])},false,['encrypt','decrypt'])
 const encoded=await seal(pair.publicKey,text)
 const {w,i,c}=JSON.parse(atob(encoded))
 const raw=await crypto.subtle.decrypt(algorithm,pair.privateKey,decode(w))
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt'])
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(i)},key,decode(c))
 if(new TextDecoder().decode(plain)!==text) throw Error('Round trip failed')
 return encoded
}
