// SVG is drawn from the graph. Coordinates are presentation state only.
export function canvas(doc,g,focus,state,positions,onPick,zoom){
 const root=doc.createElement('div')
 root.className='graph-scroll'
 const el=(tag,attrs={},text)=>{
  const e=doc.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v))
  if(text!=null)e.textContent=text
  return e
 }
 const ids=new Set([focus])
 const links=[]
 for(const r of g.rules)for(const w of r.when){
  links.push([w.id,r.to,r.key])
  if(w.id===focus||r.to===focus){ids.add(w.id);ids.add(r.to)}
 }
 const entries=zoom===0?g.nodes.filter(q=>ids.has(q.id)):g.nodes
 const W=zoom===0?620:1080,H=zoom===0?Math.max(310,ids.size*82):Math.ceil(entries.length/4)*130+40
 const svg=el('svg',{viewBox:'0 0 '+W+' '+H,width:zoom<=0?'100%':W*zoom,height:zoom<=0?H:H*zoom,role:'group','aria-label':'Question network. Choose a question or use the list below.'})
 root.append(svg)
 const paths=el('g'),boxes=el('g')
 svg.append(paths,boxes)
 const shown=new Map()
 let drag=null
 entries.forEach((q,i)=>{
  const here=q.id===focus
  const pos=zoom===0?(here?[24,H/2-31]:[396,10+i*79]):(positions[q.id]??[32+(i%4)*266,35+Math.floor(i/4)*130])
  const node=el('g',{role:'button',tabindex:0,'aria-label':q.label+', '+q.section,transform:'translate('+pos.join(' ')+')',class:'vertex'+(here?' current':'')})
  node.append(el('rect',{width:196,height:62,rx:13}),el('text',{x:13,y:25},q.label.slice(0,19)),
   el('text',{x:13,y:47,class:'sub'},q.section+' · '+(state[q.id]===undefined?'Open':state[q.id]===null?'Skipped':'Answered')))
  const activate=()=>onPick(q.id)
  node.addEventListener('keydown',e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();activate()}})
  node.addEventListener('pointerdown',e=>{
   if(e.button!==0)return
   drag={id:q.id,x:e.clientX,y:e.clientY,p:pos.slice(),moved:false}
   node.setPointerCapture(e.pointerId)
  })
  node.addEventListener('pointermove',e=>{
   if(drag?.id!==q.id||!node.hasPointerCapture(e.pointerId))return
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y
   if(Math.hypot(dx,dy)<6&&!drag.moved)return
   drag.moved=true
   if(zoom<=0)return
   pos[0]=Math.max(0,Math.min(W-196,drag.p[0]+dx/zoom))
   pos[1]=Math.max(0,Math.min(H-62,drag.p[1]+dy/zoom))
   positions[q.id]=pos
   node.setAttribute('transform','translate('+pos.join(' ')+')')
   draw()
  })
  node.addEventListener('pointercancel',()=>{drag=null})
  node.addEventListener('pointerup',()=>{const tap=drag&&!drag.moved;drag=null;if(tap)activate()})
  node.addEventListener('click',e=>{if(e.detail===0)activate()})
  boxes.append(node);shown.set(q.id,pos)
 })
 function draw(){
  paths.replaceChildren()
  for(const [from,to,key] of links){
   if(!shown.has(from)||!shown.has(to))continue
   const [a,b]=shown.get(from),[c,d]=shown.get(to)
   const side=c>a?1:-1,x=a+(side>0?196:0),y=b+31,X=c+(side>0?0:196),Y=d+31
   const highlight=from===focus||to===focus
   const colour=highlight?'#017562':'#9eafb2'
   const bend=Math.max(48,Math.abs(x-X)/2)
   const e=el('path',{d:`M${x} ${y} C${x+side*bend} ${y},${X-side*bend} ${Y},${X} ${Y}`,stroke:colour,'stroke-width':highlight?3:1.5,fill:'none'})
   e.append(el('title',{},key+' '+from+' → '+to))
   paths.append(e,el('path',{d:`M${X} ${Y} l${-10*side} -6 v12 Z`,fill:colour}))
  }
 }
 draw()
 return root
}
