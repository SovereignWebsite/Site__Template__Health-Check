// Two views of the same neutral sculpture. Topic rings and orbital trails encode
// completion. The figure, sky and light have no medical meaning.
import * as THREE from 'three'
import {humanGeometry} from './geometry.js'

const TAU = Math.PI * 2
const v = (x, y, z = 0) => new THREE.Vector3(x, y, z)
const rgb = colour => new THREE.Color(colour).convertLinearToSRGB()

function randomSequence(seed) {
  return () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296
  }
}

// The illustration palette is specified in sRGB. Convert it once at the output
// boundary, including when the renderer is writing to a linear render target.
const output = `
  gl_FragColor = sRGBTransferEOTF(vec4(clamp(c, 0., 1.), opacity));
  #include <colorspace_fragment>
`
const surfaceVertex = `
  varying vec3 p, n, eye;
  void main() {
    p = position;
    n = normalMatrix * normal;
    vec4 view = modelViewMatrix * vec4(position, 1.);
    eye = -view.xyz;
    gl_Position = projectionMatrix * view;
  }
`

// A broad key, a narrow blue fill and two opposing reflected softboxes.
// Use view-space normals so these lights follow the observer around the model.
const porcelain = `
  varying vec3 p, n, eye;
  uniform float night;
  uniform vec3 accent;
  void main() {
    vec3 N = normalize(n);
    vec3 E = normalize(eye);
    float face = clamp(dot(N,E),0.,1.);
    float edge = pow(1.-face, 2.8);
    vec3 K = normalize(vec3(-.85,.77,.42));
    float light = dot(N,K);
    float diffuse = smoothstep(-.38,.99, light);
    vec3 shadow = mix(vec3(.08,.14,.32),vec3(.12,.18,.34),night);
    vec3 mid = mix(vec3(.26,.38,.59),vec3(.33,.47,.64),night);
    vec3 c = mix(shadow, mid, smoothstep(-.56, .17, light));
    c = mix(c, vec3(.90,.96,.98), diffuse * diffuse);
    c += .23 * vec3(1.,.96,.86) * pow(max(dot(normalize(K+E),N),0.),31.);
    float reflectance = pow(clamp(dot(N,normalize(vec3(.94,.1,.22))),0.,1.),5.);
    c += vec3(.36,.235,.48) * reflectance;
    c += vec3(.035,.09,.105) * max(-N.y,0.);
    float iridescence = .5 + .5*sin(6.*face + 1.9 * p.y - 1.5 * p.x);
    vec3 glint = mix(vec3(.79,.67,1.),mix(vec3(.53,.98,1.),accent,.18),iridescence);
    c = mix(c, glint, .10*pow(1.-face, .6) + .7*edge);
    c += vec3(.09,.31,.27)*pow(max(0., dot(N,normalize(vec3(-1.,.21,-.18)))),5.);
    c = mix(c*.83, c, night);
    c += night*(.16 * edge + .08*pow(1.-face, 8.));
    c += vec3(.014) * (fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5);
    float opacity = .985;
    ${output}
  }
`

// Deliberately separate from the points. The translucent surface contributes
// contours even where a side-on hand is only a few pixels wide.
const hologlass = `
  varying vec3 p, n, eye;
  uniform float clock, night;
  void main() {
    float rim = 1.-max(0.,dot(normalize(n),normalize(eye)));
    float band = .5+.5*cos(p.y*381. - 1.2*clock);
    float scan = exp(-pow(abs(fract((p.y+1.)*.44 - clock*.071)-.5)*32.,2.));
    float contours = .4*pow(band,4.) + .4*scan;
    float h = smoothstep(-.86, .82, p.y+.27*p.x);
    vec3 c = mix(vec3(.31,.30,.86),vec3(.07,.87,.93),h);
    c += .3*pow(rim,2.) + vec3(.12,.11,.26)*contours;
    c *= mix(.57,1.,night);
    float opacity = min(.91,.08+.66*pow(rim,2.)+.44*contours + .19*(1.-night));
    ${output}
  }
`

// Evenly sample triangle area, not vertex density. The same seed on each mount
// keeps the cloud in place when a host supplies a new immutable snapshot.
function sampleSculpture(geometry, count) {
  const {position, normal} = geometry.attributes
  const ix = geometry.index.array
  const area = new Float32Array(ix.length / 3)
  const a = v(), b = v(), c = v()
  let total = 0
  for (let f = 0; f < area.length; f++) {
    a.fromBufferAttribute(position, ix[f*3])
    b.fromBufferAttribute(position, ix[f*3+1])
    c.fromBufferAttribute(position, ix[f*3+2])
    area[f] = total += b.sub(a).cross(c.sub(a)).length()
  }
  const points = new Float32Array(3*count)
  const normals = new Float32Array(3*count)
  const seeds = new Float32Array(2*count)
  const rand = randomSequence(45718)
  for (let i = 0, f = 0; i < count; i++) {
    const q = total * (i+rand()) / count
    while (f < area.length-1 && q > area[f]) f++
    const d = Math.sqrt(rand()), u = d*rand()
    const x = ix[3*f], y = ix[3*f+1], z = ix[3*f+2]
    for (let k=0; k<3; k++) {
      points[3*i+k] = (1-d)*position.array[x*3+k] + u*position.array[y*3+k] + (d-u)*position.array[z*3+k]
      normals[3*i+k] = (1-d)*normal.array[x*3+k] + u*normal.array[y*3+k] + (d-u)*normal.array[z*3+k]
    }
    seeds[2*i] = rand()
    seeds[2*i+1] = rand()
  }
  return new THREE.BufferGeometry()
    .setAttribute('position',new THREE.BufferAttribute(points,3))
    .setAttribute('normal',new THREE.BufferAttribute(normals,3))
    .setAttribute('seed',new THREE.BufferAttribute(seeds,2))
}

const cloudVertex = `
  attribute vec2 seed;
  uniform float clock, height, night;
  varying vec3 tint;
  varying float power;
  void main() {
    float flicker = .5+.5*cos(clock*1.3 + 6.283*seed.x);
    float mist = pow(seed.y, 24.);
    vec3 P = position + normal * (.001 + .11 * mist * (.55+.45*flicker));
    vec4 view = modelViewMatrix * vec4(P,1.);
    float facing = dot(normalize(normalMatrix*normal),normalize(-view.xyz));
    float front = smoothstep(-.4,.02,facing);
    float beam = exp(-pow(abs(fract((P.y+1.)*.44-clock*.071)-.5)*29.,2.));
    float shade = smoothstep(-.9,.85,P.y+.31*P.x+.18*cos(6.*P.y));
    tint = mix(vec3(.62,.36,1.), vec3(.084,1.,.934), shade);
    tint = mix(tint, vec3(1.,.52,.83), smoothstep(.82,.97,seed.x)*.9);
    tint = mix(tint, vec3(1.), beam*.42+.18*flicker);
    tint *= mix(vec3(.32,.52,.65), vec3(1.), night);
    power = (.29+.63*front)*(.61+.43*flicker)*(1.-.48*mist);
    power += .12 * beam;
    float radius = .0045 + .007 * seed.y + .0037 * beam;
    gl_Position = projectionMatrix * view;
    float pixel = .5 * height * projectionMatrix[1][1] * length(modelViewMatrix[0].xyz);
    gl_PointSize = clamp(radius * pixel / max(.01,gl_Position.w),1.3,11.);
  }
`
const dotFragment = `
  varying vec3 tint;
  varying float power;
  void main() {
    vec2 d = gl_PointCoord*2.-1.;
    float r = dot(d,d);
    if (r>1.) discard;
    vec3 c = tint;
    float opacity = clamp(power * (.73*exp(-r*7.) + .26*exp(-r*2.1)),0.,1.);
    ${output}
  }
`

function points(group, geometry, uniforms, shader, additive, order) {
  const height = {value:720}
  const dots = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms:{...uniforms,height}, vertexShader:shader, fragmentShader:dotFragment,
    transparent:true, depthWrite:false,
    blending:additive ? THREE.AdditiveBlending : THREE.NormalBlending
  }))
  const viewport = new THREE.Vector4()
  dots.onBeforeRender = renderer => { height.value = renderer.getCurrentViewport(viewport).w }
  dots.renderOrder = order
  group.add(dots)
}

const stardust = `
  attribute vec2 seed;
  uniform float clock, height, night;
  uniform vec3 accent;
  varying vec3 tint;
  varying float power;
  void main() {
    float t = clock*.20+seed.x*6.28;
    vec3 P = position + vec3(.018*cos(t),.024*sin(t),.019*sin(t*1.2));
    vec4 view = modelViewMatrix * vec4(P,1.);
    gl_Position = projectionMatrix * view;
    float h = projectionMatrix[1][1] * height * length(modelViewMatrix[0].xyz);
    gl_PointSize = clamp((.007 + .012*pow(seed.y,5.))*.5*h/max(.01,gl_Position.w),1.,12.);
    tint = mix(accent, vec3(.54,.63,.99),seed.x);
    power = (.23+.68*seed.y) * (.68+.32*sin(t*3.));
  }
`

// A moving trail per section. The tail length varies only with completion,
// never with the numerical magnitude of any answer or its clinical meaning.
// The clock uniform is frozen by the host when reduced motion is preferred.
const flowVertex = `
  attribute vec3 hue;
  attribute vec2 seed;
  uniform float clock, height, night;
  varying vec3 tint;
  varying float power;
  void main() {
    float s = seed.x;
    float a = position.x - s*1.56 * seed.y + clock*.31;
    float layer = position.y;
    float curve = sin(a);
    float x = (.77+layer*.05)*cos(a);
    float y = layer*.48 + .185*curve + .22*x;
    vec3 P = vec3(x,y,.57*curve);
    vec4 view = modelViewMatrix * vec4(P,1.);
    gl_Position = projectionMatrix * view;
    float pixel = .5*projectionMatrix[1][1]*height*length(modelViewMatrix[0].xyz);
    float peak = 1.-smoothstep(0.,.024,s);
    gl_PointSize = clamp((.014 + .008*position.z + .017*peak) * pixel / max(.01,gl_Position.w),1.4,16.);
    power = (.32 + .21*position.z) * pow(1.-s,1.35) + peak*.58;
    tint = mix(hue,vec3(1.),peak*.24*night);
  }
`
function streams(group, uniforms, sections, active, dark) {
  const paths = [], tint = [], seeds = []
  sections.forEach(({color,ratio}, index)=>{
    if (!ratio) return
    const count = Math.ceil(324 * ratio)
    const hue = rgb(color)
    for (let i=0; i<count; i++) {
      paths.push(3.32 + 2.31*index, 1.-2*(index+.5)/sections.length, Number(active === index))
      tint.push(hue.r,hue.g,hue.b)
      seeds.push(i/count, ratio)
    }
  })
  if (!paths.length) return
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position',new THREE.Float32BufferAttribute(paths,3))
    .setAttribute('hue',new THREE.Float32BufferAttribute(tint,3))
    .setAttribute('seed',new THREE.Float32BufferAttribute(seeds,2))
  // position stores phase, layer and focus, not Cartesian coordinates.
  geometry.boundingSphere = new THREE.Sphere(v(),1.3)
  points(group,geometry,uniforms,flowVertex,dark,3)
}

const planeVertex = `
  varying vec2 coord;
  void main() {
    coord = uv*2.-1.;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  }
`
const discFragment = `
  varying vec2 coord;
  uniform vec3 accent;
  uniform float night;
  void main() {
    float r = length(coord);
    float soft = (1.-smoothstep(.05,1.,r));
    float shadow = 1.-smoothstep(.03,.48,length(coord*vec2(1.,1.9)));
    float ring = 1.-smoothstep(.003,.003+fwidth(r),abs(r-.70));
    vec3 c = mix(accent,vec3(.02,.04,.11),shadow);
    float opacity = soft*.20 + shadow*.41 + ring*.25;
    ${output}
  }
`
const orbVertex = `
  varying vec2 coord;
  void main() {
    coord = uv*2.-1.;
    vec4 view = modelViewMatrix * vec4(0.,0.,0.,1.);
    view.xy += position.xy * length(modelViewMatrix[0].xyz);
    gl_Position = projectionMatrix * view;
  }
`
const orbFragment = `
  varying vec2 coord;
  uniform vec3 hue;
  uniform float clock, ratio, chosen, night;
  void main() {
    float r = length(coord);
    float aa = max(fwidth(r),.01);
    float t = mod(atan(coord.x,coord.y)+6.283185,6.283185);
    float glow = exp(-r*r*4.3);
    float ring = 1.-smoothstep(.021,.021+aa,abs(r-.49));
    float core = 1.-smoothstep(.19,.19+aa,r);
    float shimmer = .067*cos(clock*1.8);
    float pulse = 1.-smoothstep(.009,.009+aa,abs(r-.72-shimmer));
    float arc = mix(.21,.96,1.-step(ratio*6.283185,t));
    float opacity = min(1.,ring*arc+core+glow*(.23+.31*chosen)+pulse*.32*chosen);
    vec3 c = mix(hue,vec3(1.),core*night*.32);
    ${output}
  }
`

function atlas(group, uniforms, hologram, dark, colour) {
  const rand = randomSequence(51647)
  const stars = [], seeds = []
  for (let i=0; i<(hologram ? 890 : 390); i++) {
    const t = TAU*rand(), r = .46+1.08*rand()
    stars.push(Math.cos(t)*r,Math.sin(t)*r,rand()*1.35-.93)
    seeds.push(rand(),rand())
  }
  points(group, new THREE.BufferGeometry()
    .setAttribute('position',new THREE.Float32BufferAttribute(stars,3))
    .setAttribute('seed',new THREE.Float32BufferAttribute(seeds,2)), uniforms, stardust, dark, 0)
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.52,1.52),
    new THREE.ShaderMaterial({uniforms, vertexShader:planeVertex, fragmentShader:discFragment,
      transparent:true, depthWrite:false}))
  plate.rotation.x = -Math.PI/2
  plate.position.y = -1.005
  group.add(plate)
  const strokes = []
  function ellipse(point, ticks = 0, dotted = false) {
    const n = dotted ? 420 : 160
    for (let i=0; i<n; i+=dotted?2:1) strokes.push(point(i*TAU/n,1), point((i+1)*TAU/n,1))
    for (let i=0; i<ticks; i++) {
      const t = i*TAU/ticks
      strokes.push(point(t,1.01),point(t,i%10===0 ? 1.053 : i%5===0 ? 1.034 : 1.019))
    }
  }
  ellipse((t,k)=>v(.42*k*Math.cos(t),-1.002,.42*k*Math.sin(t)))
  ellipse((t,k)=>v(.71*k*Math.cos(t),-1.004,.71*k*Math.sin(t)),120,true)
  ellipse((t,k)=>v(.95*k*Math.cos(t),.09+.95*k*Math.sin(t),-.45),180)
  ellipse((t,k)=>v(.893*k*Math.cos(t),.09+.893*k*Math.sin(t),-.45),0,true)
  ellipse((t,k)=>v(1.02*k*Math.cos(t), .17+.30*Math.sin(t)+.26*Math.cos(t),.76*Math.sin(t)),0,true)
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(strokes),
    new THREE.LineBasicMaterial({color:colour,transparent:true,opacity:hologram?.24:.17,depthWrite:false}))
  group.add(lines)
}

function markers(group, uniforms, sections, active) {
  // These are topic controls around the portrait. Nothing connects a question
  // to a body part. A filled arc denotes how many values are present.
  const sites = [[-.58,.72],[.60,.42],[-.62,.19],[.65,-.19],[-.56,-.50],[.54,-.72]]
  return sections.map(({color,ratio},section)=>{
    const [x,y] = sites[section] || [Math.cos(section),Math.sin(section)]
    const position = v(x,y,.055)
    const chosen = section===active
    const size = chosen ? .18 : .14
    const bead = new THREE.Mesh(new THREE.PlaneGeometry(size,size), new THREE.ShaderMaterial({
      uniforms:{...uniforms,hue:{value:rgb(color)},ratio:{value:ratio},chosen:{value:Number(chosen)}},
      vertexShader:orbVertex,fragmentShader:orbFragment, transparent:true, depthWrite:false
    }))
    bead.position.copy(position)
    bead.renderOrder = 5
    group.add(bead)
    const s = Math.sign(x)
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      v(x-s*size*.28,y,.055), v(x-s*.107,y,.055), v(x-s*.151,y-Math.sign(y)*.044,.055)
    ]),new THREE.LineBasicMaterial({color,transparent:true,opacity:chosen?.7:.35, depthWrite:false}))
    group.add(line)
    return {section,position}
  })
}

export function portrait({mode,colors,sections,active,showAnchors=true}) {
  const group = new THREE.Group()
  const hologram = mode === 'hologram'
  const uniforms = {
    accent:{value:rgb(colors.accent)},
    clock:{value:0},
    night:{value:Number(colors.dark)}
  }
  const geometry = humanGeometry()
  const surface = new THREE.Mesh(geometry,new THREE.ShaderMaterial({
    uniforms, vertexShader:surfaceVertex, fragmentShader:hologram?hologlass:porcelain,
    transparent:true, depthWrite:!hologram
  }))
  // Write depth for the solid figure before the translucent orbital lines.
  surface.renderOrder = hologram ? 1 : -1
  group.add(surface)
  if (hologram) points(group, sampleSculpture(geometry,22000), uniforms, cloudVertex,colors.dark,2)
  atlas(group,uniforms,hologram,colors.dark,colors.accent)
  if (hologram && showAnchors) streams(group,uniforms,sections,active,colors.dark)
  const anchors = showAnchors ? markers(group,uniforms,sections,active) : []
  return {group,anchors,animate(time) { uniforms.clock.value = time }}
}
