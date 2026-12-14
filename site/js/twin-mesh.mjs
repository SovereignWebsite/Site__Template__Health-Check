// Original schematic 3D mannequin. Orthographic camera, depth buffer, interpolated vertex normals.
// Same projection for picking, labels and surface. Patient right starts at negative x.
const turn = degrees => degrees*Math.PI/180;
const profiles = [];
function form(rows,side=1) {
  const n=32, rings=[];
  for(let i=0;i<rows.length;i++){
    const [y,w,d,x=0,z=0]=rows[i], prev=rows[Math.max(0,i-1)], next=rows[Math.min(i+1,rows.length-1)];
    const dv=next[0]-prev[0], ring=[];
    for(let j=0;j<n;j++){
      const a=j*2*Math.PI/n,c=Math.cos(a),s=Math.sin(a);
      const dx=((next[3]||0)-(prev[3]||0))*side+c*(next[1]-prev[1]);
      const dz=(next[4]||0)-(prev[4]||0)+s*(next[2]-prev[2]);
      const u=d*c,v=-(u*dx+w*s*dz)/dv,t=w*s,len=Math.hypot(u,v,t)||1;
      ring.push([x*side+c*w,y,z+s*d,u/len,v/len,t/len]);
    }
    rings.push(ring);
  }
  profiles.push(rings);
}
// y, half width, depth, lateral centre, forward centre
form([[13,1,2],[15,10,12],[21,17,19],[32,20,22],[41,19,22,0,1],[47,17,19,0,3],[54,15,16,0,5],[61,12,12,0,7],[65,7,7,0,10],[66,1,1,0,10]]);
form([[36,1,1,0,21],[46,3,3,0,22],[48,2,2,0,22],[49,1,1,0,20]]);
form([[49,10,11],[61,12,13],[71,14,15],[78,25,18],[86,48,23],[95,54,27],[107,48,30,0,2],[120,43,31,0,2],[136,40,28],[155,35,25],[168,34,24],[185,39,26],[202,42,29,0,-2],[217,41,29,0,-4],[229,32,23,0,-3],[238,14,13],[240,1,1]]);
for(const side of [-1,1]){
  form([[35,1,2,19],[39,3,5,19],[45,2,3,19],[48,1,1,18]],side);
  form([[85,2,3,46],[89,11,11,48],[99,16,16,50],[111,16,16,52],[126,13,14,56],[141,13,14,60],[158,10,11,65,-3],[171,10,11,70,-4],[183,12,13,74,-2],[195,11,11,79,1],[220,7,8,88,6],[228,7,8,91,7],[240,9,7,94,8],[247,8,6,96,8],[253,2,2,96,8]],side);
  form([[230,3,3,87,9],[242,4,4,85,11],[247,2,2,83,12]],side);
  for(let j=0;j<4;j++)form([[244,2.4,2.5,89+j*4.4,9],[252,2,2,91+j*4.3,9],[263-Math.abs(j-1)*2,1.6,1.8,93+j*4,10],[265-Math.abs(j-1)*2,.5,.7,93+j*4,10]],side);
  form([[194,8,10,24],[206,18,22,23],[226,21,28,22,-2],[245,21,26,22],[266,20,23,22,2],[292,15,18,22,4],[303,13,15,23,4],[312,13,16,23,4],[322,12,14,23,4],[337,14,16,24,0],[352,16,18,25,-4],[367,14,16,25,-5],[386,10,11,25,-4],[409,7,9,25,-2],[419,8,10,25,-2],[426,9,12,26],[434,11,19,27,7],[441,12,27,29,13],[447,12,27,30,13],[449,9,24,30,12],[450,2,5,30]],side);
}
function camera(deg) {
  const c=Math.cos(turn(deg)), s=Math.sin(turn(deg));
  return ([x,y,z,nx=0,ny=0,nz=0])=>[150+x*c+z*s,y,z*c-x*s,nx*c+nz*s,ny,nz*c-nx*s];
}
const paired={shoulder:[50,99,9],arm:[60,139,8],elbow:[70,171,4],wrist_hand:[93,233,8],hip:[33,207,10],knee:[23,313,8],ankle_foot:[26,422,4]};
const points={head:[0,34,0],neck:[0,71,0],chest:[0,120,24],upper_back:[0,115,-25],lower_back:[0,174,-22],
  brain:[0,33,6],lungs:[-19,106,11],heart:[14,128,16],liver:[-19,156,13],stomach:[16,166,10],kidneys:[0,193,-10]};
for(const [part,[x,y,z]] of Object.entries(paired)){
  points['left_'+part]=[x,y,z];points['right_'+part]=[-x,y,z];
}
export function project(deg,inside=false){
  const proj=camera(deg),front=Math.cos(turn(deg))>=0;
  return Object.entries(points).filter(([id])=>inside ? ['brain','heart','lungs','liver','stomach','kidneys'].includes(id) :
    id.includes('_back') ? !front : id==='chest'?front : ['head','neck'].includes(id)||/^(left|right)_/.test(id))
    .map(([id,p])=>({id,p:proj(p)})).sort((a,b)=>b.p[2]-a.p[2])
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
export function frame(deg,scale=2){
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
