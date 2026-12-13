import {create} from './viewer/viewer.js'
import body from './examples/body.json'
import visits from './examples/visits.json'
import small from './examples/small.json'
const demos={'Body journal':body,'Health Check':visits,'Two questions':small}
const host=document.querySelector('#digital-me')
const close=create(host,body,demos)
window.addEventListener('pagehide',e=>{if(!e.persisted)close()},{once:true})
