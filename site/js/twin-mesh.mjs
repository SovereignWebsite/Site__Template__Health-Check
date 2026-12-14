// Orthographic adult illustration. The preset is a display preference only.
// The horizontal rings also drive the anchors, so a report keeps its area ID.
const turn = degrees => degrees*Math.PI/180;
export const shapes={neutral:'Neutral',female:'Female',male:'Male'};
export const sizes={smaller:'Smaller',regular:'Regular',larger:'Larger'};
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);

// Corner cutting preserves positive radii and the order of the horizontal slices.
function round(rows){
  const out=[rows[0]];
  for(let i=1;i<rows.length;i++)out.push(mix(rows[i-1],rows[i],.25),mix(rows[i-1],rows[i],.75));
  out.push(rows.at(-1));return out;
}
function section(rows,y){
  const i=rows.findIndex(p=>p[0]>=y);
  if(i<=0)return null;
  const a=rows[i-1],b=rows[i];
  return mix(a,b,(y-a[0])/(b[0]-a[0]));
}

function build(shape,size){
  const sex=shape==='male'?1:shape==='female'?-1:0;
  const mass=size==='larger'?1:size==='smaller'?-1:0;
  const height=mass===-1?.89:mass===1?1.018:1;
  const yAt=y=>450+(y-450)*height;
  const parts=[],points={};
  function part(name,rows,side=1,passes=1,n=32){
    let controls=rows.map(([y,w,d,x=0,z=0])=>[y,w,d,x*side,z]);
    for(let i=0;i<passes;i++)controls=round(controls);
    parts.push({name,controls,n});
    return controls;
  }
  const head=1+sex*.035+mass*.04;
  part('head',[[13,.2,.2],[13.5,6,8],[16,13,15],[22,18,20],[31,20,22],[41,19,22,0,1],
    [47,17,20,0,2],[54,15,16,0,5],[61,12,12,0,8],[65,7,7,0,11],[66,.3,.3,0,12]]
    .map(([y,w,d,x,z])=>[y,w*head,d*head,x,z]),1,2,40);
  part('nose',[[35,1,1,0,20],[43,2.6,3,0,22],[47,3.5,4,0,22],[49,.4,.4,0,20]]
    .map(([y,w,d,x,z])=>[y,w,d,x,z*head]),1,1,18);
  const neck=12+sex*1.5+mass*1.5,shoulder=49+sex*6+mass*5;
  const chest=43+sex*5+mass*7,waist=33+sex*4+mass*10+(mass?3:0);
  const belly=waist+3+Math.max(0,mass)*3,hips=44-sex*4+mass*7;
  const torso=part('torso',[[47,9,11,0,-4],[57,neck,13,0,-3],[69,neck,13,0,-2],
    [75,neck+4,15],[80,shoulder*.59,18],[85,shoulder*.94,22],[93,shoulder+4,24],
    [104,chest+3,27+mass*4,0,1],[118,chest,31+mass*5,0,2-sex*2],
    [132,chest-3,29+mass*5,0,2-sex],[153,waist,24+mass*7],
    [170,belly,25+mass*9,0,1+mass*2],[188,hips-3,28+mass*7,0,-1],
    [205,hips,30+mass*6,0,-3],[217,hips-1,29+mass*5,0,-4],[228,hips*.8,23,0,-3],
    [238,14,12],[240,1,1]],1,2,40);
  const onTorso=(y,side)=>{const [,,d,,z]=section(torso,y);return [0,y,z+d*side*.83];};
  Object.assign(points,{head:[0,34,0],neck:[0,70,0],chest:onTorso(120,1),
    upper_back:onTorso(115,-1),lower_back:onTorso(174,-1),brain:[0,33,6],
    lungs:[-19,106,11],heart:[14,128,16],liver:[-19,156,13],stomach:[16,166,10],kidneys:[0,193,-10]});
  for(const side of [-1,1]){
    part('ear',[[35,.5,1,19*head],[39,3,5,19*head],[45,2,3,19*head],[48,.5,1,18*head]],side,1,16);
    const armScale=1+.12*sex+.16*mass;
    const reach=shoulder-49;
    const arm=part('arm',[[84,1,2,44],[86,8,11,46],[91,14,16,48],[102,17,17,50],
      [112,16,16,52],[126,13,14,56],[141,13,14,60],[158,10,11,65,-3],[171,10,11,70,-4],
      [183,12,13,74,-2],[195,11,11,79,1],[220,7,8,88,6],[228,7,8,91,7],
      [240,9,7,94,8],[247,8,6,96,8],[253,2,2,96,8]].map(([y,w,d,x,z])=>{
        const scale=y>220?1:armScale;
        const t=Math.min(1,Math.max(0,(y-115)/95));
        return [y,w*scale,d*scale,x+reach*(1-t)+t*mass*7,z];
      }),side,1,32);
    const offset=mass*7;
    part('thumb',[[230,2,3,87+offset,9],[242,4,4,85+offset,11],[247,1,1,83+offset,12]],side,1,14);
    for(let j=0;j<4;j++)part('finger',[[244,2.4,2.5,89+j*4.4+offset,9],[252,2,2,91+j*4.3+offset,9],
      [263-Math.abs(j-1)*2,1.6,1.8,93+j*4+offset,10],[265-Math.abs(j-1)*2,.5,.7,93+j*4+offset,10]],side,0,12);
    const thigh=hips/2;
    const leg=part('leg',[[192,6,10,thigh],[205,thigh-3,22+mass*5,thigh],[226,thigh,28+mass*5,thigh,-2],
      [245,thigh-.5,26+mass*5,thigh],[266,thigh-1,23+mass*5,thigh,2],[292,15+mass*2,18,22+mass*3-sex,4],
      [303,13+mass,15,23+mass*3,4],[312,13+mass,16,23+mass*3,4],[322,12+mass,14,23+mass*3,4],
      [337,14+mass,16,24+mass*3],[352,16+mass*2,18,25+mass*3,-4],[367,14+mass*2,16,25+mass*3,-5],
      [386,10+mass,11,25+mass*3,-4],[409,7,9,25+mass*3,-2],[419,8,10,25+mass*3,-2],
      [426,9,12,26+mass*3],[434,11,19,27+mass*3,7],[441,12,27,29+mass*3,13],
      [447,12,27,30+mass*3,13],[449,9,24,30+mass*3,12],[450,2,5,30+mass*3]],side);
    const prefix=side===1?'left_':'right_';
    for(const [name,y] of Object.entries({shoulder:99,arm:139,elbow:171,wrist_hand:233,hip:207,knee:313,ankle_foot:422})){
      const [,w,d,x,z]=section(y<180||name==='wrist_hand'?arm:leg,y);
      points[prefix+name]=[x+(name==='hip'?side*w*.46:0),y,z+d*.35];
    }
  }
  for(const point of Object.values(points))point[1]=yAt(point[1]);
  return {points,profiles:parts.map(p=>surface(p,parts,yAt))};
}

// Blend the normals near joins so the lighting rolls across the shoulder and
// neck. The triangle vertices stay on horizontal rings for span rasterisation.
function surface({name,controls,n},parts,yAt){
  let rings=controls.map(([y,w,d,x,z],i)=>{
    const a=controls[Math.max(0,i-1)],b=controls[Math.min(i+1,controls.length-1)];
    const dy=yAt(b[0])-yAt(a[0]);
    const joins=[];
    for(const other of parts){
      if(other.name===name||!['torso','head','arm','leg','ear','nose'].includes(other.name))continue;
      if(other.name!=='torso' && name!=='torso' && name!=='head' && other.name!=='head')continue;
      const q=section(other.controls,y),lo=section(other.controls,y-.1),hi=section(other.controls,y+.1);
      if(q&&lo&&hi&&Math.abs(q[3]-x)<q[1]+w+5)joins.push({q,lo,hi});
    }
    const ring=[];
    for(let j=0;j<n;j++){
      const theta=j*2*Math.PI/n,c=Math.cos(theta),s=Math.sin(theta);
      const X=x+c*w,Z=z+s*d;
      const dx=b[3]-a[3]+c*(b[1]-a[1]),dz=b[4]-a[4]+s*(b[2]-a[2]);
      let u=d*c,t=w*s,v=-(u*dx+t*dz)/dy,len=Math.hypot(u,v,t)||1;
      u/=len;v/=len;t/=len;
      for(const {q,lo,hi} of joins){
        const px=(X-q[3])/q[1],pz=(Z-q[4])/q[2],r=Math.hypot(px,pz);
        const span=y<67?3:9;
        const k=1-Math.abs(r-1)*Math.min(q[1],q[2])/span;
        if(k<=0||r<.1)continue;
        const U=px/q[1],T=pz/q[2];
        const V=-(U*(hi[3]-lo[3]+px/r*(hi[1]-lo[1]))+T*(hi[4]-lo[4]+pz/r*(hi[2]-lo[2])))/(yAt(hi[0])-yAt(lo[0]));
        const L=Math.hypot(U,V,T)||1;
        const affinity=Math.min(1,Math.max(0,(U*u+V*v+T*t)/L+1));
        const f=k*k*(3-2*k)*affinity/L;
        u+=U*f;v+=V*f;t+=T*f;
        len=Math.hypot(u,v,t)||1;u/=len;v/=len;t/=len;
      }
      ring.push([X,yAt(y),Z,u,v,t]);
    }
    return ring;
  });
  // Average adjacent normals only, leaving positions and hit targets intact.
  if(['head','arm','torso','leg'].includes(name)){
    for(let pass=0;pass<2;pass++)rings=rings.map((ring,i)=>ring.map((p,j)=>{
      if(!i||i===rings.length-1)return p;
      const l=ring[(j+n-1)%n],r=ring[(j+1)%n],a=rings[i-1][j],b=rings[i+1][j];
      const avg=k=>p[k]*4+l[k]+r[k]+a[k]+b[k];
      const u=avg(3),v=avg(4),t=avg(5),len=Math.hypot(u,v,t)||1;
      return [p[0],p[1],p[2],u/len,v/len,t/len];
    }));
  }
  return rings;
}
let cached;
function model(shape,size){
  if(!cached||cached.shape!==shape||cached.size!==size)cached={shape,size,...build(shape,size)};
  return cached;
}
function camera(deg) {
  const c=Math.cos(turn(deg)), s=Math.sin(turn(deg));
  return ([x,y,z,nx=0,ny=0,nz=0])=>[150+x*c+z*s,y,z*c-x*s,nx*c+nz*s,ny,nz*c-nx*s];
}
// When two projected joints overlap, keep the selected one as the tap target.
export function project(deg,inside=false,shape='neutral',size='regular',selected=null){
  const {points}=model(shape,size);
  const proj=camera(deg),front=Math.cos(turn(deg))>=0;
  return Object.entries(points).filter(([id])=>inside ? ['brain','heart','lungs','liver','stomach','kidneys'].includes(id) :
    id.includes('_back') ? !front : id==='chest'?front : ['head','neck'].includes(id)||/^(left|right)_/.test(id))
    .map(([id,p])=>({id,p:proj(p)})).sort((a,b)=>Number(b.id===selected)-Number(a.id===selected)||b.p[2]-a.p[2])
    .filter(({p},i,arr)=>!arr.slice(0,i).some(a=>Math.hypot(a.p[0]-p[0],a.p[1]-p[1])<20));
}
export function pick(projected,x,y){
  let dist=22, result=null;
  for(const item of projected){
    const d=Math.hypot(x-item.p[0],y-item.p[1]);
    if(d<dist){dist=d;result=item.id;}
  }
  return result;
}
// Resolve four subpixels per canvas pixel. Retain only the depth and colour
// working buffers between frames. Each returned image owns its pixels.
let buffers;
export function frame(deg,scale=2,shape='neutral',size='regular'){
  const {profiles}=model(shape,size);
  const width=300*scale,height=470*scale,w=width*2,h=height*2;
  if(buffers?.width!==width)buffers={width,depth:new Float32Array(w*h),rgb:new Uint32Array(w*h)};
  const {depth,rgb}=buffers;
  depth.fill(-Infinity);rgb.fill(0);
  const projectVertex=camera(deg%360);
  function vertex(p){
    const [x,y,z,X,Y,Z]=projectVertex(p);
    const light=Math.max(0,-.65*X-.38*Y+.61*Z);
    const rim=(1-Math.abs(Z))**2,shine=Math.max(0,-.38*X-.24*Y+.89*Z)**19;
    const edge=rim*60+shine*54;
    // Sample at pixel centres. Keep the rim blue even at grazing angles.
    return [x*scale*2-.5,y*scale*2-.5,z,29+light*88+edge*.65,
      Math.min(255,74+light*121+edge*.84),Math.min(255,117+light*108+edge)];
  }
  function triangle(a,b,c){
    const ax=a[0],ay=a[1],bx=b[0]-ax,by=b[1]-ay,cx=c[0]-ax,cy=c[1]-ay;
    const det=bx*cy-by*cx;
    if(det<.0001)return;
    // Profile rings are horizontal. Each triangle joins one horizontal
    // edge to an apex, so interpolate the two ends of each covered span.
    const left=cy===0?a:b,right=c,tip=cy===0?b:a;
    const y0=left[1],height=tip[1]-y0;
    const first=Math.ceil(Math.min(y0,tip[1])),last=Math.floor(Math.max(y0,tip[1]));
    const inv=1/(right[0]-left[0]);
    const dz=(right[2]-left[2])*inv,dr=(right[3]-left[3])*inv;
    const dg=(right[4]-left[4])*inv,db=(right[5]-left[5])*inv;
    for(let y=first;y<=last;y++){
      const t=(y-y0)/height,u=1-t;
      const x0=left[0]*u+tip[0]*t,x1=right[0]*u+tip[0]*t;
      const start=Math.ceil(Math.min(x0,x1)-1e-6),end=Math.floor(Math.max(x0,x1)+1e-6);
      const offset=start-x0;
      let z=u*left[2]+t*tip[2]+offset*dz,R=u*left[3]+t*tip[3]+offset*dr;
      let G=u*left[4]+t*tip[4]+offset*dg,B=u*left[5]+t*tip[5]+offset*db;
      for(let i=y*w+start,stop=y*w+end;i<=stop;i++,z+=dz,R+=dr,G+=dg,B+=db){
        if(depth[i]>=z)continue;
        depth[i]=z;
        rgb[i]=(R<<16)|(G<<8)|(B|0);
      }
    }
  }
  for(const rings of profiles){
    let old=null;
    for(const ring of rings){
      const row=ring.map(vertex);
      if(old)for(let i=0;i<row.length;i++){
        const j=(i+1)%row.length;
        triangle(old[i],row[i],old[j]);triangle(old[j],row[i],row[j]);
      }
      old=row;
    }
  }
  // Empty samples reduce opacity only. Including them in RGB would add a dark fringe.
  const rgba=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const j=2*(y*w+x),a=rgb[j],b=rgb[j+1],c=rgb[j+w],d=rgb[j+w+1];
    if(!(a|b|c|d))continue;
    const n=(a?1:0)+(b?1:0)+(c?1:0)+(d?1:0),i=4*(y*width+x);
    rgba[i]=((a>>16)+(b>>16)+(c>>16)+(d>>16))/n;
    rgba[i+1]=((a>>8&255)+(b>>8&255)+(c>>8&255)+(d>>8&255))/n;
    rgba[i+2]=((a&255)+(b&255)+(c&255)+(d&255))/n;
    rgba[i+3]=255*n/4;
  }
  return rgba;
}
