// Geometry adapted from site/js/digital-me-viewer.js
  // Sample elliptical cross sections along a neutral standing pose. Each row is
  // [height from crown, lateral offset, half width, depth radius, forward offset].
  const cloud = [];
  function contours(rows, side) {
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      for (let y = a[0]; y < b[0]; y++) {
        const t = (y - a[0]) / (b[0] - a[0]);
        const [, x, w, d, z] = a.map((v, k) => v + t * (b[k] - v));
        const count = Math.ceil(2.4 * (w + d));
        for (let j = 0; j < count; j++) {
          const angle = (j + (y % 2) * 0.5) * 2 * Math.PI / count;
          const nx = Math.cos(angle), nz = Math.sin(angle);
          cloud.push([side * x + nx * w, y, z + nz * d, nx, nz]);
        }
      }
    }
  }
  contours([
    [0,0,2,2,0],[2,0,7,8,0],[6,0,10,12,0],[12,0,11,13,0],
    [19,0,10,12,1],[24,0,8,9,4],[28,0,5,5,7],[29,0,1,1,9]
  ], 0);
  contours([
    [18,0,7,7,-1],[31,0,7,8,-1],[35,0,14,10,0],[39,0,24,12,0],
    [46,0,24,15,0],[54,0,23,16,1],[68,0,19,13,0],[76,0,18,13,0],
    [91,0,22,15,-1],[100,0,22,14,-2],[106,0,12,9,-2],[109,0,2,2,-2]
  ], 0);
  for (const side of [-1, 1]) {
    contours([
      [38,22,3,5,0],[41,24,6,8,0],[48,26,7,9,0],[63,30,5,7,-2],
      [73,33,4,5,-3],[79,35,5,6,-2],[95,39,3,4,3],[101,40,3,5,5],
      [112,41,2,3,7],[115,42,1,1,8]
    ], side);
    contours([
      [90,11,9,12,-1],[101,12,11,14,-1],[112,13,10,12,0],[132,15,7,8,1],
      [141,15,6,7,2],[147,15,6,7,0],[155,16,7,9,-3],[164,17,6,7,-4],
      [182,18,4,5,-4],[188,18,5,6,-4],[191,19,5,11,1],[195,20,6,15,5],[198,20,5,14,5]
    ], side);
  }

export function paint(canvas,active,counts,yaw){
 const ctx=canvas.getContext('2d'),w=canvas.clientWidth,h=canvas.clientHeight
 if(!w||!h)return
 const ratio=Math.min(2,devicePixelRatio)
 canvas.width=w*ratio;canvas.height=h*ratio;ctx.scale(ratio,ratio)
 const u=Math.min(h/220,w/118),cx=w/2,cy=h/2,s=Math.sin(yaw),c=Math.cos(yaw)
 ctx.strokeStyle='#90eafa44'
 for(let i=1;i<=4;i++){
  ctx.beginPath();ctx.ellipse(cx,cy+100*u,17*u*i,2.4*u*i,0,0,7);ctx.stroke()
 }
 ctx.globalCompositeOperation='lighter'
 for(const [x,y,z,nx,nz] of cloud){
  const k=u*480/(480-z*c+x*s),a=c*nz-s*nx
  const region=y<34?0:Math.abs(x)>26?3:y<65?4:y<106?2:1
  ctx.fillStyle=active===region?'#ffc28a':counts[region]?'#5bffca':'#74bfff'
  ctx.globalAlpha=(a<0?.09:.43+.37*Math.abs(nx*c+nz*s))
  const r=k*(.49+.12*a)
  ctx.fillRect(cx+(x*c+z*s)*k,cy+(y-99)*k,r,r)
 }
}
