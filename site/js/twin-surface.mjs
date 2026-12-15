import {frame,project,pick} from './twin-mesh.mjs';
export function twinSurface(canvas,choose,rotate,markers){
  const ctx=canvas.getContext?.('2d');
  if(!ctx)return null;
  let drag,cache,oldAngle,oldShape,oldSize,points=[],angle=0,inside=false,raf;
  function ring(x,y,r,fill,stroke,w=1){
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    if(stroke){ctx.lineWidth=w;ctx.strokeStyle=stroke;ctx.stroke();}
  }
  function draw(state){
    const {selected,shape,size}=state;
    angle=state.angle;inside=state.inside;
    const scale=2;
    if(!cache){
      cache=(canvas.ownerDocument||document).createElement('canvas');cache.width=300*scale;cache.height=470*scale;
    }
    if(oldAngle!==angle||oldShape!==shape||oldSize!==size){
      cache.getContext('2d').putImageData(new ImageData(frame(angle,scale,shape,size),cache.width,cache.height),0,0);
      oldAngle=angle;oldShape=shape;oldSize=size;
    }
    ctx.setTransform(2,0,0,2,0,0);
    ctx.clearRect(0,0,300,470);
    ctx.strokeStyle='#548fb055';ctx.lineWidth=.8;
    for(const radius of [48,77,110]){
      ctx.beginPath();ctx.ellipse(150,441,radius,radius*.18,0,0,Math.PI*2);ctx.stroke();
    }
    ctx.globalAlpha=inside?.52:.97;
    ctx.drawImage(cache,0,0,300,470);ctx.globalAlpha=1;
    points=project(angle,inside,shape,size,selected);
    markers(ctx,points,ring,state);
  }
  const pos=e=>{const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*300/r.width,(e.clientY-r.top)*470/r.height];};
  canvas.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return;
    drag={x:e.clientX,y:e.clientY,angle,id:e.pointerId};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const delta=e.clientX-drag.x;
    if(Math.abs(delta)<5&&!drag.moved)return;
    drag.moved=true;
    cancelAnimationFrame(raf);
    raf=requestAnimationFrame(()=>{if(drag)rotate((drag.angle+delta*1.1+3600)%360,inside);});
  });
  function end(e){
    if(!drag||drag.id!==e.pointerId)return;
    const start=drag;drag=null;cancelAnimationFrame(raf);
    if(start.moved||e.type!=='pointerup')rotate(angle,inside);
    else if(Math.abs(start.y-e.clientY)<10)choose(pick(points,...pos(e)),true);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,end);
  canvas.addEventListener('keydown',e=>{
    if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();rotate((angle+(e.key==='ArrowLeft'?345:15))%360,inside);}
    if(e.key==='Escape')choose(null);
  });
  return {draw};
}
