// The dashboard supplies a single, already folded set of readings. Nothing
// here loads a visit, calls a store, infers a shape or creates a rating.
import {shapes,sizes} from './twin-mesh.mjs';
import {twinSurface} from './twin-surface.mjs';
import {intensity} from './me-portrait.mjs';

function marks(ctx,points,ring,{selected,readings,references}){
  // Selected marker last so it remains legible in profile.
  for(const {id,p:[x,y]} of points.slice().reverse()){
    const n=readings.get(id),active=id===selected,colour=intensity(n);
    if(active||n!=null)ring(x,y,active?23:14,colour+'42');
    if(n!=null&&references.has(id)){
      ctx.setLineDash([5,3]);
      ring(x,y,active?19:15,null,'#081729',4);
      ring(x,y,active?19:15,null,'#fff',1.7);
      ctx.setLineDash([]);
    }
    ring(x,y,active?13:n!=null?10:6,'#081729',colour,active?3:1.7);
    if(n==null)ring(x,y,active?5:2,colour);
    else{
      ctx.fillStyle=colour;ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.font=active?'bold 16px system-ui':'bold 13px system-ui';
      ctx.fillText(String(n),x,y);
    }
  }
}

export function deskFigure(doc,h,flat,state,choose,views){
  const canvas=h('canvas',{width:600,height:940,tabindex:0,role:'img',class:'desk-twin'});
  const fallback={node:flat.figure,render:flat.render};
  let surface;
  try { surface=twinSurface(canvas,choose,turn,marks); } catch { return fallback; }
  if(!surface)return fallback;
  state.shape??='neutral';
  state.size??='regular';
  const selector=(field,label,values)=>{
    const el=h('select',{'aria-label':'Figure '+field,onchange:e=>{
      state[field]=e.target.value;draw();
    }},Object.entries(values).map(([value,text])=>h('option',{value},text)));
    el.value=state[field];
    return h('label',{},label,el);
  };
  const slider=h('input',{type:'range',min:0,max:360,'aria-label':'Rotate Digital Me',
    oninput:e=>turn(+e.target.value,state.view==='Inside')});
  const degrees=h('span',{});
  const controls=h('div',{class:'desk-3d'},
    h('div',{class:'desk-presets'},selector('shape','Shape',shapes),selector('size','Size',sizes)),
    canvas,h('div',{class:'desk-angle'},degrees,slider));
  const node=h('div',{class:'desk-model'},controls,flat.figure);
  const toggle=h('button',{type:'button',onclick:()=>{
    state.flat=!state.flat;draw();
  }},'2D');
  let current,failed=false;
  function turn(angle,inside){
    state.angle=angle;
    state.view=inside?'Inside':angle>90&&angle<270?'Back':'Front';
    views.forEach((b,i)=>b.setAttribute('aria-pressed',String(['Front','Back','Inside'][i]===state.view)));
    draw();
  }
  function draw(){
    const {area,readings,name,references}=current;
    const {shape,size,view,angle}=state;
    if(!failed&&!state.flat){
      try{
        surface.draw({selected:area,shape,size,angle,inside:view==='Inside',readings,references});
        slider.value=Math.round(angle);
        degrees.textContent=Math.round(angle)+'°';
        canvas.setAttribute('aria-label','Digital Me, '+shapes[shape]+', '+sizes[size]+'. '+(name||'No selection')+
          (readings.has(area)?', '+readings.get(area)+' out of 10':'')+'. Drag or use arrow keys to rotate. Choose a region with Body area.');
      }catch{failed=true;}
    }
    const simple=failed||!!state.flat;
    controls.hidden=simple;
    flat.figure.setAttribute('display',simple?'block':'none');
    flat.figure.style.setProperty('display',simple?'block':'none');
    toggle.hidden=failed;
    toggle.textContent=simple?'3D':'2D';
    toggle.setAttribute('aria-label',simple?'Switch to 3D':'Switch to 2D');
    if(simple)flat.render(view,area,readings,name,references);
  }
  function render(view,area,readings,name,references){
    current={area,readings,name,references};
    const back=state.angle>90&&state.angle<270;
    if(state.angle==null||view!=='Inside'&&back!==(view==='Back'))state.angle=view==='Back'?180:0;
    draw();
  }
  return {node,toggle,render};
}
