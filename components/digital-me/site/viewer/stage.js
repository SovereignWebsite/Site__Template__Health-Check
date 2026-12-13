// One WebGL context per instance. Only explicit reports have body coordinates.
import * as THREE from 'three'
import {portrait} from './portrait.js'
import {spatial} from './spatial.js'
import {controls, enterVR} from './controls.js'
import {titleFor, format} from './projection.js'

export const regions = Object.fromEntries(Object.entries({
  left_arm:[.317,.30,.052], right_arm:[-.317,.30,.052],
  left_knee:[.141,-.47,.106], right_knee:[-.141,-.47,.106],
  head:[0,.90,.121], back:[0,.36,-.143]
}).map(([id,[x,y,z]])=>[id,{id,x,y,z}]))

function release(group) {
  const all = new Set()
  group.traverse(o => {
    if(o.geometry) all.add(o.geometry)
    for(const m of [].concat(o.material || [])){
      for (const t of Object.values(m)) if(t?.isTexture) all.add(t)
      all.add(m)
    }
  })
  for (const item of all) item.dispose()
  group.clear()
}

export function makeStage(container, select, announce, readyVR) {
  const canvas=document.createElement('canvas')
  canvas.tabIndex=0
  canvas.setAttribute('aria-label','3D view. Drag or use arrows to rotate, pinch or use plus and minus to zoom. Shift and arrows pan. Home resets.')
  const overlay=document.createElement('div')
  overlay.className='overlay'
  let gpu
  try {
    const context=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
    if (!context) return null
    gpu=new THREE.WebGLRenderer({canvas,context,alpha:true,antialias:true})
  } catch {return null}
  container.append(canvas,overlay)
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(35.36,1,.01,70)
  camera.position.set(0,0,4)
  const sun=new THREE.DirectionalLight(0xffeee6,1.8)
  sun.position.set(2,4,3)
  scene.add(new THREE.HemisphereLight(0xf6ffff,0x46577f,1.6),sun)
  const signal=new AbortController()
  let current, input, handle=0, alive=true, visible=true, dirty=true, vr=false, stopVR
  let sizeDirty=true
  let picks=[], last=0, time=0, animated=false, paused=false
  const isGlobe=()=>input.mode==='observatory'||input.mode==='graph'
  const projection=new THREE.Vector3()
  const screen=(v,w,h)=>{
    projection.copy(v).project(camera)
    return {x:(projection.x+1)*w/2,y:(1-projection.y)*h/2,
      inside:Math.abs(projection.z)<1&&Math.abs(projection.x)<1&&Math.abs(projection.y)<1}
  }
  function projectLabels() {
    const w=canvas.clientWidth,h=canvas.clientHeight
    for (const a of picks) {
      const {x,y,inside}=screen(a.position,w,h)
      const behind=a.body && ((camera.position.z<0)!==(a.id==='back')) && Math.abs(camera.position.z)>.35
      a.x=x; a.y=y; a.shown=inside && !behind
      if(a.body)for(const m of a.objects)m.visible=!behind
      if(!a.el) continue
      const b=a.el
      b.hidden=!a.shown
      if(b.hidden)continue
      const label=b.querySelector('.annotation')
      b.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px)'
      if(label){
        let side=x>w/2?1:-1
        if (a.body && a.id==='head') side=-1
        if(a.body&&w<465){
          const dx=Math.max(-x+4,Math.min(w-x-label.offsetWidth-4,-label.offsetWidth/2))
          const dy=y>label.offsetHeight+55?-label.offsetHeight-24:24
          label.style.transform='translate('+dx+'px,'+dy+'px)'
        } else if(isGlobe()){
          const aim=a.labelPosition?screen(a.labelPosition,w,h):{x,y:y+(y>h/2?32:-32)}
          const dx=Math.max(-x+6,Math.min(w-x-label.offsetWidth-6,aim.x-x-label.offsetWidth/2))
          const top=Math.max(2-y,Math.min(h-y-label.offsetHeight-2,aim.y-y-label.offsetHeight/2))
          label.style.transform='translate('+dx+'px,'+top+'px)'
        } else {
          if (side>0 && x+label.offsetWidth+31>w)side=-1
          if (side<0 && x-label.offsetWidth-31<0)side=1
          label.classList.toggle('left',side<0)
          label.style.transform='translate('+(side>0?24:-label.offsetWidth-24)+'px,-50%)'
        }
      }
    }
  }
  function request(){
    if(!handle && alive && visible && !paused && !document.hidden && !vr)handle=requestAnimationFrame(frame)
  }
  function invalidate(){dirty=true;request()}
  function frame(t){
    handle=0
    if(!alive||!current||paused||!visible||vr||document.hidden)return
    if(dirty||t-last>=1000/30-1){
      // Resizing a WebGL drawing buffer clears it. Resize only when the same
      // frame will draw, including after a hidden or offscreen interval.
      if(sizeDirty && !sizeForFrame())return
      if(animated)time+=Math.min(65,t-last)/1000
      last=t
      current.animate(time)
      if(dirty)projectLabels()
      gpu.render(scene,camera)
      dirty=false
    }
    if(animated)request()
  }
  function resize(){sizeDirty=true;invalidate()}
  function sizeForFrame(){
    const w=container.clientWidth,h=container.clientHeight
    if (!w||!h||!input||vr)return
    camera.aspect=w/h
    // Allow room on either side for body labels, topic hubs and the orbital scene.
    const minWidth=isGlobe()?3.22:input.local?1.65:1.87
    camera.fov=2*Math.atan(Math.max(2.55,minWidth/camera.aspect)/8)*180/Math.PI
    camera.updateProjectionMatrix()
    const dpr=Math.min(globalThis.devicePixelRatio||1,1.75,Math.sqrt(1600000/(w*h)))
    if(gpu.getPixelRatio()!==dpr)gpu.setPixelRatio(dpr)
    if(canvas.width!==Math.floor(w*dpr)||canvas.height!==Math.floor(h*dpr))gpu.setSize(w,h,false)
    sizeDirty=false
    return true
  }
  function hit(x,y){
    const box=canvas.getBoundingClientRect()
    let nearest,distance=25
    for (const a of picks) if(a.shown){
      const d=Math.hypot(x-box.left-a.x,y-box.top-a.y)
      if(d<distance){distance=d;nearest=a}
    }
    return nearest
  }
  const orbit=controls({canvas,camera,invalidate,tap(x,y){const a=hit(x,y);if(a)select(a)}})
  canvas.addEventListener('pointermove',e=>{
    const a=hit(e.clientX,e.clientY)
    canvas.style.cursor=e.buttons?'grabbing':a?'pointer':'grab'
    canvas.title=a?.caption||''
  },{signal:signal.signal})
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();announce('3D paused. Answers remain available in the list.')},{signal:signal.signal})
  canvas.addEventListener('webglcontextrestored',invalidate,{signal:signal.signal})
  document.addEventListener('visibilitychange',invalidate,{signal:signal.signal})
  // Chromium and mobile Safari can replace their compositing surface during
  // rotation. Repaint once after the resize burst even in still mode.
  let settled
  globalThis.addEventListener('resize',()=>{
    clearTimeout(settled)
    settled=setTimeout(resize,135)
  },{signal:signal.signal})
  const size=new ResizeObserver(resize)
  size.observe(container)
  const visibility=new IntersectionObserver(entries=>{
    // A quick viewport change can queue both exit and entry together.
    visible=entries[entries.length-1].isIntersecting
    if(visible)resize()
  })
  visibility.observe(container)
  function regionPins() {
    for(const [i,q] of input.questions.entries()) {
      const r=regions[q.id]
      if(!r)continue
      const item=input.visit.answers[q.id], chosen=input.question===i
      const position=new THREE.Vector3(r.x,r.y,r.z)
      const supplied=item.state==='value'
      const hue=chosen?input.colors.warm:input.colors.accent
      const material=new THREE.MeshBasicMaterial({color:hue,transparent:true,opacity:supplied?.9:.45,depthTest:true})
      const mark=new THREE.Mesh(new THREE.SphereGeometry(chosen?.023:.014,12,8),material)
      mark.position.copy(position)
      current.group.add(mark)
      const objects=[mark]
      if (supplied && item.value>0) {
        const radius=.055+item.value*.0085
        const blob=new THREE.Mesh(new THREE.SphereGeometry(radius,16,12),
          new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{hue:{value:new THREE.Color(hue)},strength:{value:(chosen?.8:.32)*(.35+item.value/12)}},
            vertexShader:'varying vec3 n;void main(){ n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
            fragmentShader:'uniform vec3 hue;uniform float strength;varying vec3 n;void main(){gl_FragColor=vec4(hue,strength*pow(abs(normalize(n).z),2.));\n#include <colorspace_fragment>\n}'}))
        blob.position.copy(position)
        current.group.add(blob)
        objects.push(blob)
      }
      current.anchors.push({position,question:i,id:q.id,body:true,item,chosen,objects})
    }
  }
  function label(a){
    const {sections,active,questions,question,visit}=input
    const q=questions[a.question]
    const selected=q?a.question===question:a.section===active
    a.caption=q?titleFor(q)+' · '+format(q,visit.answers[q.id]):sections[a.section].name
    if(q&&!a.body&&!selected)return
    const b=document.createElement('div')
    b.className='anchor'+(selected?' selected':'')+(a.body?' onbody':'')
    if(a.body){
      const s=document.createElement('button')
      s.dataset.pick='body'+a.question
      s.className='pin'+(a.item.state==='value'?a.item.value===0?' zero':'':' gap')
      s.setAttribute('aria-label',a.caption)
      s.setAttribute('aria-pressed',String(selected))
      s.onclick=()=>select(a)
      b.append(s)
    }
    if(!a.body||selected){
      const text=document.createElement('button')
      text.dataset.pick=a.question!=null?'node'+a.question:'section'+a.section
      text.className='annotation'+(isGlobe()?' cluster':'')
      text.textContent=a.caption
      if(a.body)text.tabIndex=-1
      text.onclick=()=>select(a)
      b.append(text)
    }
    a.el=b;overlay.append(b)
  }
  function update(data){
    const reset=!input || data.mode!==input.mode || input.local!==data.local
    const turn=input?.question!==data.question
    input=data; animated=data.motion
    if(current){scene.remove(current.group);release(current.group)}
    current=isGlobe()?spatial(data):portrait({...data,showAnchors:!data.local})
    if(!isGlobe()&&data.local)regionPins()
    picks=current.anchors
    overlay.replaceChildren()
    picks.forEach(label)
    scene.add(current.group)
    const back=data.local && !isGlobe() && data.questions[data.question].id==='back'
    if(reset || (data.local && turn && !isGlobe())) {
      orbit.reset()
      if(back)orbit.rotate(Math.PI,0)
    }
    if(reset)resize()
    invalidate()
  }
  function focus(){
    const point=picks.find(a=>a.question===input.question) || picks.find(a=>a.question==null&&a.section===input.active)
    if(point)orbit.focus(point.position,isGlobe()?1.75:1.55)
  }
  if(globalThis.self===globalThis.top && navigator.xr && globalThis.isSecureContext) navigator.xr.isSessionSupported('immersive-vr').then(ok=>{
    if(ok&&alive)readyVR()
  }).catch(()=>{})
  async function enter(){
    if(vr||!current)return
    vr=true
    const done=()=>{vr=false;stopVR=null;if(alive){resize();invalidate()}}
    try {stopVR=await enterVR({renderer:gpu,scene,camera,anchors:picks,activate:select,done,signal:signal.signal})}
    catch {done();if(alive)announce('VR could not start. You can still use the 3D view.')}
  }
  return {update,orbit,enter,focus,
    pause(value){paused=value;if(!value){resize();invalidate()}},
    dispose(){
      alive=false;clearTimeout(settled)
      signal.abort();stopVR?.()
      orbit.dispose();size.disconnect();visibility.disconnect()
      cancelAnimationFrame(handle)
      if(current)release(current.group)
      gpu.dispose();gpu.forceContextLoss()
      canvas.remove();overlay.remove()
      current=null;input=null;picks=[]
    }
  }
}
