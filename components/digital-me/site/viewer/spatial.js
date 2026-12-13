// Two spatial projections of the same read-only snapshot. All geometry is local.
// Edges encode membership only. Position on an orbit carries no health meaning.
import * as THREE from 'three'
import { humanGeometry } from './geometry.js'

const V = THREE.Vector3
const C = THREE.Color
const TAU = 2 * Math.PI
const white = new C(0xffffff)
const clockVertex = `
 varying vec3 vNormal, vPoint, vView;
 void main() {
   vNormal = normalize(normalMatrix * normal);
   vPoint = position;
   vec4 eye = modelViewMatrix * vec4(position, 1.);
   vView = -eye.xyz;
   gl_Position = projectionMatrix * eye;
 }
`
const output = `
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
`

// Crystalline hubs, the figure and the smaller solid answer nodes share one shader.
function enamel(colour, dark, human = false) {
  return new THREE.ShaderMaterial({
    uniforms: { pigment:{value:colour}, night:{value:dark}, figure:{value:human} },
    vertexShader: clockVertex,
    fragmentShader: `
      varying vec3 vNormal, vPoint, vView;
      uniform vec3 pigment;
      uniform bool night, figure;
      void main() {
        vec3 n = normalize(vNormal), v = normalize(vView);
        float a = max(0.,dot(n,v));
        vec3 light = normalize(vec3(-.67,.75,.57));
        float shade = dot(n,light)*.5+.5;
        float rim = pow(1.-a, 1.7);
        float shine = max(0.,dot(reflect(-light,n),v));
        vec3 fill = pigment * (.04 + .66*shade*shade);
        if(figure) {
          fill *= .55;
          fill += pigment * (.18 + 1.5*rim);
          fill += vec3(.33,.40,.66) * pow(shade,8.);
        } else {
          fill += pigment * (.22 + .72*pow(a,4.));
          fill += mix(vec3(1.),pigment,.65) * rim;
        }
        fill += vec3(1.) * (.7*pow(shine,34.) + .26*pow(shine,6.));
        if(night) fill += vec3(.75,.94,1.) * pow(1.-a, 4.);
        else fill *= .54+.39*shade;
        gl_FragColor = vec4(fill, 1.);
        ${output}
      }
    `
  })
}

// Soft discs, glows, sparkles and atmospheric dust in one depth-tested batch.
// View-space quads stay circular on a stereo display and avoid point-size limits.
function sprites(group) {
  const positions=[], offsets=[], pigments=[], effects=[]
  function dot(centre, radius, colour, opacity, focus=1) {
    for (const k of [0,1,2,0,2,3]) {
      positions.push(...centre.toArray())
      offsets.push(k===0 || k===3 ? -radius : radius, k<2 ? -radius : radius)
      pigments.push(colour.r,colour.g,colour.b)
      effects.push(opacity,focus,radius)
    }
  }
  function finish() {
    if (!positions.length) return
    const g = new THREE.BufferGeometry()
    for (const [key,values,size] of [['position',positions,3],['offset',offsets,2],['pigment',pigments,3],['effect',effects,3]]) {
      g.setAttribute(key, new THREE.Float32BufferAttribute(values,size))
    }
    const material = new THREE.ShaderMaterial({
      transparent:true, depthWrite:false,
      vertexShader: `
        attribute vec2 offset;
        attribute vec3 pigment, effect;
        varying vec2 uv0;
        varying vec3 tint;
        varying vec2 fx;
        void main() {
          tint=pigment;
          uv0=offset/effect.z;
          fx=effect.xy;
          vec4 p=modelViewMatrix*vec4(position,1.);
          p.xy += offset * length(modelMatrix[0].xyz);
          gl_Position=projectionMatrix*p;
        }
      `,
      fragmentShader: `
        varying vec2 uv0;
        varying vec3 tint;
        varying vec2 fx;
        void main(){
          float d = max(0.,1.-length(uv0));
          gl_FragColor = vec4(tint,fx.x*pow(d,fx.y));
          ${output}
        }
      `
    })
    const mesh=new THREE.Mesh(g,material)
    mesh.renderOrder=-2
    group.add(mesh)
  }
  return {dot, finish}
}

function lines(group) {
  const positions=[], colours=[]
  function stroke(points, colour, alpha) {
    for(let i=1; i<points.length; i++) {
      positions.push(...points[i-1].toArray(),...points[i].toArray())
      for(let j=0; j<2; j++) colours.push(colour.r,colour.g,colour.b,alpha)
    }
  }
  function orbit(centre, radius, colour, alpha, rotation=null, arc=TAU, start=Math.PI/2, steps=80) {
    const curve=[]
    for(let i=0; i<=steps; i++) {
      const a=start+arc*i/steps
      const point=new V(Math.cos(a)*radius,Math.sin(a)*radius,0)
      if(rotation) point.applyEuler(rotation)
      curve.push(point.add(centre))
    }
    stroke(curve,colour,alpha)
  }
  function finish() {
    if(!positions.length) return
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
    g.setAttribute('color',new THREE.Float32BufferAttribute(colours,4))
    group.add(new THREE.LineSegments(g,new THREE.LineBasicMaterial({
      vertexColors:true,transparent:true,depthWrite:false
    })))
  }
  return {stroke,orbit,finish}
}

function mineral(colour, index) {
  return new THREE.ShaderMaterial({
    uniforms: {pigment:{value:colour}, kind:{value:index%5}},
    vertexShader:clockVertex,
    fragmentShader: `
      varying vec3 vNormal,vPoint,vView;
      uniform vec3 pigment;
      uniform int kind;
      float hash(vec3 p){
        p=fract(p*vec3(.1031,.1030,.0973));
        p+=dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }
      float noise3(vec3 p){
        vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        vec3 t=vec3(1.,0.,1.);
        float a=mix(hash(i),hash(i+t.xyy),f.x);
        float b=mix(hash(i+t.yxy),hash(i+t.xxy),f.x);
        float c=mix(hash(i+t.yyx),hash(i+t.xyx),f.x);
        float d=mix(hash(i+t.yxx),hash(i+t.xxx),f.x);
        return mix(mix(a,b,f.y),mix(c,d,f.y),f.z);
      }
      float clouds(vec3 p){
        return .54*noise3(p)+.25*noise3(2.16*p)+.13*noise3(4.3*p)+.08*noise3(9.*p);
      }
      void main() {
        vec3 n=normalize(vNormal), v=normalize(vView), p=normalize(vPoint);
        float sun=dot(n,normalize(vec3(-.81,.57,.25)));
        float w = clouds(3.*p);
        float u = clouds(17.*p + 8.*w);
        float lat = p.y + .27*(w-.5) + .04*(u-.5);
        float lit = .02 + .98*pow(max(0.,sun+.08),.8);
        float fres = 1. - max(0.,dot(n,v));
        float feature;
        if (kind==0 || kind==3) {
          feature = .24*sin(36.*lat)+.12*sin(145.*lat)+.42*u+.33;
        } else if (kind==1) {
          feature = smoothstep(.28,.58,w)*.74+.32*u;
        } else if (kind==2) {
          feature = .74*u+.26*w+.25*smoothstep(.55,.61,w);
        } else {
          feature = smoothstep(.32,.65,.6*w+.4*u);
        }
        vec3 stone=mix(.16*pigment, 1.3*pigment,feature);
        stone=mix(stone,vec3(.92,.98,1.),.53*smoothstep(.58,1.,feature));
        vec3 col = stone*lit + vec3(.003,.006,.021);
        col+=mix(pigment,vec3(1.),.39)*pow(fres,3.)*(.28+lit);
        col+=pigment*.25*pow(fres,1.4);
        gl_FragColor=vec4(col,1.);
        ${output}
      }
    `
  })
}

// Central observer and a brass-edged, stepped viewing platform.
function platform({figure, mesh, orbit, stroke, dot, ink, accent, dark}) {
  const y=-.79, z=.53
  figure.rotation.y=Math.PI-.42
  figure.scale.setScalar(.247)
  figure.position.set(0,y+.247,z)
  const brass=new C(dark ? '#f9d7a1' : '#91522e')
  const base=new C(dark ? '#111d37' : '#2d465d')
  const stone=new THREE.MeshPhongMaterial({color:base,emissive:base,emissiveIntensity:.33,shininess:58})
  const horizontal=new THREE.Euler(-Math.PI/2,0,0)
  for(let i=0; i<4; i++) {
    const r=.55+.27*i
    const centre=new V(0,y-.085*i,z)
    mesh(new THREE.CylinderGeometry(r,r+.012,.084,96),stone,centre.clone().add(new V(0,-.043,0)))
    orbit(centre,r,brass,.82,horizontal,TAU,0,132)
    orbit(centre,r-.032,accent,.6,horizontal,TAU,0,132)
    orbit(centre,r-.08,ink,.21,horizontal,TAU,0,132)
    for(let k=0; k<120; k++) {
      const d=k%10===0 ? .087 : .025
      const angle=TAU*k/120
      const v=new V(Math.sin(angle),0,Math.cos(angle))
      stroke([v.clone().multiplyScalar(r-.09).add(centre),v.clone().multiplyScalar(r-.09-d).add(centre)],brass,k%10===0 ? 0.85:.36)
      if(k%10===0) dot(v.multiplyScalar(r).add(centre),.016,brass,.93,.45)
    }
  }
  orbit(new V(0,y,z),.23,brass,.52,horizontal)
  orbit(new V(0,y,z),.195,accent,.52,horizontal)
}

function pointOnOrbit(centre, radius, angle, tilt) {
  return new V(radius*Math.cos(angle),radius*Math.sin(angle),0).applyEuler(tilt).add(centre)
}

function heavens(api) {
  const {dot, dark, random, accent, ink, orbit, group} = api
  const haze = new C(dark ? '#8474f8' : '#8086e5')
  const pink = new C(dark ? '#ffb2b4' : '#b96d7f')
  const stars=new THREE.Group()
  group.add(stars)
  const space=sprites(stars)
  // Seeded so changing visits cannot move a constellation.
  for(let i=0;i<2800;i++) {
    const angle=random()*TAU
    const t = random()*2-1
    const pos=new V(Math.sqrt(1-t*t)*Math.cos(angle),t,Math.sqrt(1-t*t)*Math.sin(angle)).multiplyScalar(5.4)
    const colour=ink.clone().lerp(i%2 ? pink : accent, random()*.73)
    space.dot(pos,.004+.020*random()**4,colour,.34+.63*random(),.5)
    if(i%41===0) space.dot(pos,.10,colour,.37,2)
  }
  for (let i=0;i<800;i++) {
    const a=TAU*random()
    const y=.6+Math.sin(a*1.4)*1.22 + (random()+random()+random()-1.5)*1.15
    const pos=new V(5.1*Math.sin(a),y,5.1*Math.cos(a))
    if(i%6===0) space.dot(pos,.35+1.86*random(),i%5===0?pink:i%2?haze:accent,dark ? 0.07:.034,2)
    else space.dot(pos,.005+random()*.011,ink,random()*.52,.55)
  }
  space.finish()
  for(let i=0;i<3;i++) {
    const plane = new THREE.Euler(1.33,.21*i,.18+i*.05)
    orbit(new V(0,-.48,0),2.9+.41*i,i===2?ink:accent,.23,plane,TAU,0,173)
  }
  dot(new V(0,-.11,-1.8),1.26,accent,dark ? 0.28:.22,2.5)
  platform(api)
}

function galaxy(api, item) {
  const {index, centre, colour, selected, count} = item
  const {mesh, sphere, dot, orbit, updates, dark, random} = api
  const r=count===1 ? .35 : [.247,.121,.215,.157,.118,.138][index%6]
  const ball=mesh(sphere,mineral(colour,index),centre,r)
  const axis=[.31,-.48,.26,-.27,.31][index%5]
  ball.rotation.order='ZXY'
  ball.rotation.z=axis
  updates.push(t=>{ball.rotation.y=t*.038})
  dot(centre,r*2.04,colour,dark ? 0.9:.46,1.4)
  dot(centre,r*3.5,colour,dark ? 0.32:.16,2.25)
  if (index===0) {
    // Thin independent rings with a visible division and a dust belt.
    const tilt=new THREE.Euler(1.34,-axis,0)
    for(let i=0;i<32;i++) {
      if(i===20||i===21) continue
      orbit(centre,r*(1.24+.019*i),colour.clone().lerp(white,.36),.17+random()*.56,tilt,TAU,0,112)
    }
    for(let i=0;i<215;i++) {
      dot(pointOnOrbit(centre,r*(1.72+.32*random()),random()*TAU,tilt),.002+random()*.005,colour,.76)
    }
  }
  if(selected) {
    orbit(centre,r*1.115,colour,.85)
    orbit(centre,r*1.158,colour,.47,null,TAU*.16,.4)
    orbit(centre,r*1.158,colour,.47,null,TAU*.16,Math.PI+.4)
  }
  const path=new THREE.Euler(index===0 ? 0.56:.53, index%2===0 ? -.31 :.34, .14)
  const distance=r+.142
  orbit(centre,distance,colour,selected ? 0.76:.44,path)
  return {r,distance,path}
}

function network(api) {
  const {figure,ink,dark,accent,random,dot,orbit,stroke}=api
  figure.scale.setScalar(.557)
  figure.rotation.y=-.19
  const centre=new V(0,0,-.13)
  dot(centre,.88,accent,dark ? 0.4:.22,1.85)
  for(let i=0;i<650;i++) {
    const p=new V((random()-.5)*4.75,(random()-.5)*3.4,(random()-.6)*2.52)
    dot(p,.002+.006*random(),i%3===0?accent:ink,.1+random()*.38,.66)
  }
  for(let i=0;i<3;i++) {
    orbit(centre,.65+i*.031,accent,.17+i*.09,new THREE.Euler(-.28,.62,.27),TAU*(i===1 ? 0.75:1),-1.5)
  }
  for(let i=0;i<120;i++) {
    const a=TAU*i/120
    const v=new V(Math.cos(a),Math.sin(a),0)
    stroke([v.clone().multiplyScalar(1.11).add(centre),v.multiplyScalar(i%5===0?1.142:1.12).add(centre)],ink,i%5===0 ? 0.31:.16)
  }
  const flat=new THREE.Euler(-Math.PI/2,0,0)
  for(const r of [.18,.21,.25]) orbit(new V(0,-.565,0),r,accent,.6,flat)
}

function stem(api, item) {
  const {colour, centre, selected, index}=item
  const {sphere,smallSphere,mesh,stroke,orbit,updates,dot,random,dark}=api
  const r=selected ? 0.116:.087
  const angle=Math.atan2(centre.y,centre.x)
  const p=new V(.045*Math.cos(angle),.11*Math.sin(angle),-.19)
  const side=new V(-Math.sin(angle),Math.cos(angle),0)
  const tangent=centre.clone().sub(p)
  for(let i=0;i<5;i++) {
    const from=p.clone().addScaledVector(side,(i-2)*.021)
    const a=from.clone().addScaledVector(tangent,.42).addScaledVector(side,.13+i*.035)
    const b=centre.clone().addScaledVector(tangent,-.39).addScaledVector(side,-.08-i*.046)
    a.z+=.04*i
    b.z-=.28-.1*i
    const curve=new THREE.CubicBezierCurve3(from,a,b,centre)
    stroke(curve.getPoints(48),colour,i===2 ? 0.92:selected ? 0.58:.32)
    if(i===2) {
      const bead=mesh(smallSphere,new THREE.MeshBasicMaterial({color:colour.clone().lerp(white,.41)}),centre,.014)
      updates.push(t=>curve.getPoint(.5+.5*Math.sin(t*1.49+index),bead.position))
    }
    for(let k=0;k<13;k++) dot(curve.getPoint(random()),.003+random()*.008,colour,.8,.67)
  }
  mesh(sphere,enamel(colour,dark),centre,r)
  dot(centre,r*3.7,colour,.65,2)
  orbit(centre,r+.032,colour,selected ? 0.94:.51)
  orbit(centre,r+.057,colour,.38,null,TAU*.65,angle-.68)
  const path=new THREE.Euler(.15,index%2===0 ? 0.28:-.31,.15)
  orbit(centre,.239,colour,.28,path,TAU*.79,angle-1.25)
  return {r,path,distance:.316}
}

function satellite(api,item,q,index,answer,point) {
  const {colour,centre}=item
  const {question,anchors,ink,dark,smallSphere,mesh,dot,stroke,orbit,graph}=api
  const picked=index===question
  const r=graph?(picked ? 0.054:.043):.029
  const actual=answer?.state==='value'
  const tint=actual?colour:ink
  if(graph) {
    const mid=point.clone().lerp(centre,.55)
    const unit=point.clone().sub(centre).normalize()
    mid.add(new V(unit.y*.11,-unit.x*.11,unit.y*.17))
    const curve=new THREE.QuadraticBezierCurve3(centre,mid,point)
    stroke(curve.getPoints(24),colour,picked ? 0.95:actual ? 0.73:.36)
    if(picked) {
      dot(curve.getPoint(.58),.016,colour,1,.72)
      dot(curve.getPoint(.58),.066,colour,.57,1.86)
    }
  }
  if(actual) {
    mesh(smallSphere,enamel(tint,dark),point,r)
    dot(point,r*2.73,tint,.67,1.7)
    if ((q.type==='scale'||q.type==='number') && q.max>q.min) {
      const part=THREE.MathUtils.clamp((answer.value-q.min)/(q.max-q.min),0,1)
      orbit(point,r+.015,colour,.26)
      if(part>0) orbit(point,r+.015,ink,.85,null,-TAU*part)
    }
  } else {
    // A missing response is an open circle. A withheld response has deliberate gaps.
    const n=answer?.state==='withheld'?6:1
    for(let i=0;i<n;i++) {
      const sweep=n===1?TAU:.68
      const arc=TAU*i/n
      orbit(point,r,tint,.86,null,sweep,arc)
      orbit(point,r-.006,tint,.56,null,sweep,arc)
    }
  }
  if(picked) {
    orbit(point,r+.033,ink,.96)
    orbit(point,r+.043,colour,.76)
  }
  anchors.push({position:point,section:item.index,question:index,r})
}

function layout(i,n,graph) {
  const chart=[[-.72,.50,.26],[.55,.55,-.2],[.89,-.13,.18],[.35,-.61,.01],[-.74,-.4,-.12]]
  const worlds=[[-.91,.34,.13],[-.27,.71,-.32],[.51,.39,-.48],[.95,-.21,.23],[-.48,-.33,.27]]
  if(n===3) return new V(...(graph ? chart : worlds)[[0,2,4][i]])
  if(n===4) return new V(...(graph ? chart : worlds)[[0,1,3,4][i]])
  if(n===5) return new V(...(graph ? chart : worlds)[i])
  if(n===6) {
    const chart6=[[-.60,.56,.185],[.55,.58,-.19],[.94,.02,.13],[.53,-.57,-.13],[-.59,-.56,.04],[-.93,.018,-.14]]
    const worlds6=[[-.91,.32,.11],[-.26,.67,-.32],[.39,.49,-.13],[.97,-.082,.16],[-.62,-.34,-.04],[.36,-.277,.07]]
    return new V(...(graph?chart6:worlds6)[i])
  }
  if(n===1) return graph?new V(.735,.16,.17):new V(.18,.32,-.34)
  const a=Math.PI+.41-TAU*i/n
  return new V(.83*Math.cos(a),.61*Math.sin(a)+(graph?0:.29),.29*Math.sin(2.75*a))
}

export function spatial({mode,colors,sections,active,questions,visit,question}) {
  const group=new THREE.Group()
  const graph=mode==='graph'
  const updates=[], anchors=[]
  const dark=colors.dark, ink=new C(colors.ink), accent=new C(colors.accent)
  const sphere=new THREE.SphereGeometry(1,36,24)
  const smallSphere=new THREE.SphereGeometry(1,16,12)
  let seed=974
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  function mesh(geometry,material,position,scale=1) {
    const object=new THREE.Mesh(geometry,material)
    object.position.copy(position)
    object.scale.setScalar(scale)
    group.add(object)
    return object
  }
  const figure=mesh(humanGeometry(),enamel(ink.clone().lerp(accent,.52),dark,true),new V())
  const spots=sprites(group), trace=lines(group)
  const api={group,graph,random,figure,mesh,ink,accent,dark,sphere,smallSphere,updates,anchors,question,
    stroke:trace.stroke,orbit:trace.orbit,dot:spots.dot}
  if(graph) network(api)
  else heavens(api)
  sections.forEach((section,i)=>{
    const selected=i===active, count=sections.length
    const colour=new C(section.color)
    const centre=layout(i,count,graph)
    const item={index:i,centre,colour,selected,count}
    const rows=[]
    questions.forEach((q,j)=>{if(q.section===section.name) rows.push(j)})
    const {r,path,distance}=graph?stem(api,item):galaxy(api,item)
    // Label placement is separate from the 3D target so both the label and
    // the object's true centre remain usable after the viewer rotates.
    const labelPosition=centre.clone()
    if(graph) {
      if(Math.abs(centre.y)>.3) labelPosition.y-=Math.sign(centre.y)*.219
      else labelPosition.x-=Math.sign(centre.x)*.275
    } else {
      labelPosition.y-=r*.59
    }
    anchors.push({position:centre,labelPosition,section:i,r})
    const a=Math.atan2(centre.y,centre.x)
    rows.forEach((j,k)=>{
      const q=questions[j]
      const spread=Math.min(2.71, (rows.length-1)*.78)
      const angle=graph?a-.13+spread*(k/(rows.length-1||1)-.5):TAU*k/rows.length+.38+i
      const point=pointOnOrbit(centre,distance,angle,path)
      satellite(api,item,q,j,visit.answers[q.id],point)
    })
  })
  trace.finish()
  spots.finish()
  return {group,anchors,animate(time) { for(const update of updates) update(time) }}
}
