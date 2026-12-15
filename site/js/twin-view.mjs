import {twinSurface} from './twin-surface.mjs';
import {key,sym} from './twin-graph.mjs';

const ink={pain:'#ff8894',stiff:'#ffce70',weak:'#b7a3ff'};
export function twinView(canvas,choose,rotate){
  return twinSurface(canvas,choose,rotate,(ctx,points,ring,{selected,values,linked})=>{
    for(const {id,p:[x,y]} of points){
      const active=selected===id,related=linked.includes(id);
      const col=active?'#60ffe2':related?'#a5e9ff':'#b4cedc';
      if(active||related)ring(x,y,active?20:11,col+'29',col+'88');
      if(active)ring(x,y,14,null,col,2);
      ring(x,y,active?9:6,'#081729',col,1.6);
      ring(x,y,active?4.6:related?3:1.6,col);
      const kinds=Object.keys(sym).filter(k=>values.has(key(id,k)));
      if(kinds.length){
        const side=x>150?1:-1;
        const cx=side>0?252:48,cy=y>400?y-27:y+18;
        ctx.strokeStyle='#d2f7ff88';ctx.beginPath();ctx.moveTo(x+side*9,y);ctx.lineTo(x+side*20,cy);ctx.lineTo(cx,cy);ctx.stroke();
        const w=kinds.length*28+6;
        ctx.fillStyle='#051326';ctx.fillRect(cx-w/2,cy-11,w,22);
        ctx.font='bold 13px system-ui';ctx.textAlign='center';
        kinds.forEach((k,i)=>{
          ctx.fillStyle=ink[k];ctx.fillText(sym[k]+values.get(key(id,k)),cx-w/2+i*28+17,cy+4.5);
        });
      }
    }
  }) || {draw(){}};
}
