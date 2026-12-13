import {rehearsal} from './envelope.mjs'

const get=id=>document.getElementById(id)
const product=get('back').querySelector('span').textContent
const health=product==='Health check'
const designs=health
 ? [['Daybreak','clay','health1.svg'],['Journal','carbon','health2.svg'],['Atlas','lilac','orchard.webp'],['Reader view','ink','health4.svg'],['Visit sheet','lagoon','health5.svg']]
 : [['Project map','carbon','appdata1.svg'],['Guided run','lilac','glass.webp'],['File inspector','lagoon','appdata3.svg'],['API console','ink','appdata4.svg'],['Field notes','clay','appdata5.svg']]
const themes={clay:'Clay',carbon:'Carbon',ink:'High contrast',lilac:'Iris',lagoon:'Lagoon'}
const query=new URLSearchParams(location.search)
const id=/^[1-5]$/.test(query.get('design'))?Number(query.get('design')):1
const [design,initial,image]=designs[id-1]
const pack=query.get('view')==='pack'
const palette=!pack&&Object.hasOwn(themes,query.get('theme'))?query.get('theme'):initial
const theme=themes[palette]
const version=document.querySelector('.sws-version')?.textContent.trim()||'Design preview 03'
const view=pack?'Design pack':'Interactive demo'
document.documentElement.dataset.theme=palette
get('back').href='../lab/?'+(pack?'pack='+id:'design='+id+'&theme='+palette)
get('art').src='../lab/'+image
get('context').textContent=view+' / 0'+id
get('design').textContent=design
get('theme').textContent=theme
get('version').textContent=version

const note=get('note'),identity=get('identity'),alert=get('alert')
let draft
function step(panel,title,index){
 for(const id of ['compose','preview','result'])get(id).hidden=panel!==id
 get('title').textContent=title
 get('step').textContent='0'+index+' / 03'
 alert.textContent=''
 get('title').focus()
}
note.oninput=()=>{
 get('count').textContent=note.value.length+' / 1200'
 alert.textContent=''
}
get('review').onclick=()=>{
 if(!note.value.trim()){
  alert.textContent='Write a note first.'
  return note.focus()
 }
 const topic=document.querySelector('input[name=topic]:checked').value
 draft={product,design,theme,version,view,topic,note:note.value.trim()}
 get('metadata').textContent=[product,design,theme,topic].join(' · ')
 get('quote').textContent=draft.note
 identity.checked=false
 identity.onchange()
 step('preview','Review your note',2)
}
identity.onchange=()=>{
 get('identityInfo').textContent=identity.checked
  ? 'The test will include sam@example.invalid inside the envelope. No account is connected.'
  : 'No email included. Live delivery will require Google sign-in and explicit permission to share your address with Design.'
}
get('edit').onclick=()=>{step('compose','What did you notice?',1);note.focus()}
get('again').onclick=()=>{get('sample').textContent='';get('edit').click()}
get('seal').onclick=async()=>{
 const controls=[identity,get('seal'),get('edit')]
 controls.forEach(control=>control.disabled=true)
 get('seal').textContent='Testing…'
 try{
  const payload={type:'design.rehearsal/v1',...draft,...(identity.checked?{reply:'sam@example.invalid'}:{})}
  get('sample').textContent=await rehearsal(JSON.stringify(payload))
  get('result').querySelector('.buttons').append(get('save'))
  step('result','Verified locally. Nothing sent.',3)
 }catch{
  alert.textContent='Encryption is unavailable. Your note is still here. You can copy the text or save a draft.'
  get('preview').append(get('save'))
 }finally{
  controls.forEach(control=>control.disabled=false)
  get('seal').textContent='Test encryption →'
 }
}
get('save').onclick=()=>{
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob(['Unsent design feedback\n',Object.values(draft).join('\n')],{type:'text/plain;charset=utf-8'}))
 link.download='design-note.txt'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
