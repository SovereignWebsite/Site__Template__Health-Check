// Visit history. All axes use the supplied answer scale, never a health score.
// Only the lighting of the public mannequin is cached across mounts.
import { humanGeometry } from './geometry.js'

const W = 256, H = 448
const lighting = new Map()

// Orthographic, software-rendered thumbnails use the same vertices and coordinate
// system as the WebGL figure, with no canvas context per visit beyond ordinary 2D.
function lightFigure(back) {
  if (lighting.has(back)) return lighting.get(back)
  const mesh = humanGeometry()
  const pos = mesh.attributes.position.array, normals = mesh.attributes.normal.array
  const indices = mesh.index.array, sign = back ? -1 : 1
  const projected = new Float32Array(pos.length)
  const depth = new Float32Array(W * H).fill(-Infinity)
  const light = new Uint8ClampedArray(W * H)
  for (let i = 0; i < pos.length; i += 3) {
    projected[i] = W / 2 + 200 * sign * pos[i]
    projected[i + 1] = 220 - 200 * pos[i + 1]
    projected[i + 2] = sign * pos[i + 2]
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i+1] * 3, c = indices[i+2] * 3
    const x = projected[a], y = projected[a + 1]
    const bx = projected[b] - x, by = projected[b+1] - y
    const cx = projected[c] - x, cy = projected[c+1] - y
    const det = bx * cy - cx * by
    if (Math.abs(det) < 1e-6) continue
    const xmax = x + Math.max(0, bx, cx), ymax = y + Math.max(0, by, cy)
    for (let py = Math.ceil(y + Math.min(0, by, cy)); py <= ymax; py++) {
      for (let px = Math.ceil(x + Math.min(0, bx, cx)); px <= xmax; px++) {
        const s = ((px - x) * cy - (py - y) * cx) / det
        const t = ((py - y) * bx - (px - x) * by) / det
        if (s < 0 || t < 0 || s + t > 1) continue
        const p = py * W + px, r = 1 - s - t
        const z = projected[a+2] * r + projected[b+2] * s + projected[c+2] * t
        if (depth[p] >= z) continue
        depth[p] = z
        const nx = sign * (normals[a] * r + normals[b] * s + normals[c] * t)
        const ny = normals[a+1] * r + normals[b+1] * s + normals[c+1] * t
        const nz = Math.abs(normals[a+2] * r + normals[b+2] * s + normals[c+2] * t)
        const key = Math.max(0, -.62 * nx + .57 * ny + .53 * nz)
        const edge = (1 - nz) * (1 - nz)
        const stripe = (py + z * 36 + 180) % 9 < 1.3 ? 30 : 0
        light[p] = 36 + 133 * key + 160 * edge + stripe
      }
    }
  }
  mesh.dispose()
  lighting.set(back, light)
  return light
}

function figureImage(light, colour, dark) {
  const image = new ImageData(W, H)
  const values = image.data
  const hex = colour.length === 4 ? colour.slice(1).replace(/./g, c => c+c) : colour.slice(1)
  const [r,g,b] = hex.match(/../g).map(c => parseInt(c, 16))
  for (let i = 0; i < light.length; i++) {
    if (!light[i]) continue
    const level = light[i] / 255
    const top = .2 * (1 - i / light.length)
    const tone = dark ? .26 + .82 * level + top : .58 + .50 * level
    const gloss = dark ? 80 * level * level * level * level : 140 * level * level
    values[i * 4] = r * tone + gloss
    values[i * 4 + 1] = g * tone + gloss
    values[i * 4 + 2] = b * tone + gloss
    values[i * 4 + 3] = 255
  }
  return image
}

const css = `
.dm-history {
  --hl: color-mix(in srgb, var(--hi) 78%, var(--hb));
  --hg: color-mix(in srgb, var(--hi) 14%, transparent);
  --label: var(--mono, ui-monospace, monospace);
  position:relative; isolation:isolate; width:100%; height:100%; min-width:0;
  overflow:hidden; container-type:inline-size; display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(0,1fr) auto;
  color:var(--hi); font-variant-numeric:tabular-nums;
  background:radial-gradient(ellipse 78% 58% at 45% 40%,color-mix(in srgb, var(--ha) 7%, transparent),transparent 95%);
}
.dm-history *, .dm-history *::before, .dm-history *::after {box-sizing:border-box}
.dm-history .dh-heading {display:flex; align-items:center; justify-content:space-between; gap:18px; padding:clamp(14px,3cqi,30px) clamp(14px,3.6cqi,40px) 10px}
.dm-history .dh-title {font-size:clamp(16px,2.5cqi,24px); font-weight:600; letter-spacing:-.035em; line-height:1.22; margin:0; text-wrap:balance; overflow-wrap:anywhere}
.dm-history .dh-kicker {font:500 11px/1.4 var(--label); text-transform:uppercase; color:var(--ha); letter-spacing:.1em; margin:0 0 6px}
.dm-history .dh-readouts {display:flex; align-items:stretch; gap:14px; flex:0 0 auto; max-width:45%}
.dm-history .dh-readouts>div {padding-left:14px; border-left:1px solid var(--hg); text-align:left; overflow-wrap:anywhere}
.dm-history .dh-readouts span {display:block; font:500 11px/1.5 var(--label); color:var(--hl)}
.dm-history .dh-readouts strong {font-size:clamp(16px,2.2cqi,23px); font-weight:620; line-height:1.3; letter-spacing:-.025em;}
.dm-history .dh-base {color:var(--hp)}
.dm-history .dh-current {color:var(--ha)}
.dm-history .dh-stage {--axis:clamp(35px,5.2cqi,54px); --row:40px; --plot:39%; --gap:17px; position:relative; min-width:0; min-height:0; display:flex; padding:0 clamp(8px,1.6cqi,20px) 0 0;}
.dm-history .dh-axis {flex:0 0 var(--axis); display:grid; grid-template-rows:1fr var(--plot) var(--row); text-align:right; font:11px/1 var(--label); color:var(--hl)}
.dm-history .dh-axis>div {position:relative; grid-row:2; margin:calc(var(--gap) + 17px) 6px var(--gap) 0}
.dm-history .dh-axis span {position:absolute; right:0; transform:translateY(-50%)}
.dm-history .dh-strip {overflow:auto hidden; overscroll-behavior-inline:contain; min-width:0; width:100%; height:100%; scrollbar-width:none; touch-action:pan-x pan-y pinch-zoom; position:relative}
.dm-history .dh-strip::-webkit-scrollbar {display:none}
.dm-history .dh-track {display:flex; min-width:100%; height:100%; min-height:0; user-select:none; -webkit-user-select:none}
.dm-history .dh-entry {flex:1 0 var(--col); min-width:0; max-width:310px; display:grid; grid-template-rows:minmax(0,1fr) var(--plot) var(--row); overflow:hidden; position:relative; z-index:0; text-align:center; align-items:stretch; justify-items:stretch; min-height:0; color:var(--hi); background:transparent; border:0; box-shadow:none; cursor:pointer; border-radius:0; line-height:1.3; font-family:inherit; font-weight:500; padding:0; margin:0; transition:none; transform:none}
.dm-history .dh-entry:first-child {margin-inline-start:auto}
.dm-history .dh-entry:last-child {margin-inline-end:auto}
.dm-history .dh-entry::before {content:""; position:absolute; inset:2px 3px 2px; z-index:-1; border-radius:14px; pointer-events:none}
.dm-history .dh-entry[data-kind=base]::before, .dm-history .dh-entry[aria-pressed=true]::before {background:linear-gradient(to bottom,transparent,color-mix(in srgb, var(--hc) 12%, transparent) 44%, color-mix(in srgb,var(--hc) 5%,transparent)); border:1px solid color-mix(in srgb, var(--hc) 20%, transparent)}
.dm-history .dh-entry:hover::before {background:color-mix(in srgb,var(--hc) 12%,transparent)}
.dm-history .dh-entry:focus-visible {outline:2px solid var(--ha); outline-offset:-3px; border-radius:14px}
.dm-history .dh-entry > * {pointer-events:none}
.dm-history .dh-figure {position:relative; display:block; height:100%; width:100%; padding:0; overflow:hidden; background:radial-gradient(ellipse closest-side,color-mix(in srgb, var(--hc) 11%,transparent),transparent)}
.dm-history .dh-figure>* {position:absolute; inset:0; width:100%; height:100%; object-fit:contain; display:block;}
.dm-history .dh-entry[data-kind=rest] canvas {opacity:.79}
.dm-history .dh-entry:hover canvas {opacity:1}
.dm-history .dh-plot {position:relative; display:block; margin:calc(var(--gap) + 17px) 0 var(--gap); border-block:1px solid var(--hg)}
.dm-history .dh-plot::before, .dm-history .dh-plot::after {content:""; position:absolute; inset:50% 0 auto; border-top:1px solid var(--hg)}
.dm-history .dh-plot::after {inset:var(--compare) 0 auto; border-top:var(--guide,0); opacity:.7}
.dm-history .dh-mark {position:absolute; left:50%; bottom:0; transform:translateX(-50%); height:var(--level); width:clamp(10px,2.2cqi,22px); background:linear-gradient(to bottom, color-mix(in srgb,var(--hc) 48%,transparent),color-mix(in srgb,var(--hc) 4%, transparent))}
.dm-history .dh-mark::after {content:""; position:absolute; inset:0 50% auto auto; width:1.5px; height:100%; background:var(--hc)}
.dm-history .dh-pin {position:absolute; left:50%; bottom:var(--level); transform:translate(-50%,50%); border-radius:50%; width:10px; height:10px; background:var(--hb); border:2px solid var(--hc); z-index:1}
.dm-history .dh-entry[data-kind=current] .dh-pin {background:var(--ha); box-shadow:0 0 0 5px color-mix(in srgb,var(--ha) 24%,transparent)}
.dm-history .dh-entry[data-kind=base] .dh-pin {border-radius:1px; transform:translate(-50%,50%) rotate(45deg)}
.dm-history .dh-value {position:absolute; z-index:2; left:50%; width:max-content; max-width:96%; padding:0 4px; border-radius:6px; background:var(--hb); transform:translateX(-50%); bottom:calc(var(--level) + 9px); font-size:clamp(14px,2.2cqi,20px); font-weight:650; color:var(--hc); letter-spacing:-.025em; overflow-wrap:anywhere; line-height:1.18; text-shadow:0 1px 3px var(--hb)}
.dm-history .dh-gap .dh-value {font:500 11px/1.2 var(--label); color:var(--hl); padding:3px; letter-spacing:0; bottom:50%; transform:translate(-50%,50%)}
.dm-history .dh-discrete .dh-plot {border:0; margin-block:0; display:flex; align-items:center; justify-content:center}
.dm-history .dh-discrete .dh-plot::before, .dm-history .dh-discrete .dh-plot::after {display:none}
.dm-history .dh-discrete .dh-value {position:static; width:auto; background:transparent; transform:none; font-size:clamp(13px,1.7cqi,17px); text-wrap:balance; padding-inline:5px}
.dm-history .dh-visit {font:500 12px/1 var(--label); color:var(--hl); align-self:center; justify-self:center; padding:7px 6px; border-radius:7px}
.dm-history .dh-entry[data-kind=base] .dh-visit {color:var(--hp)}
.dm-history .dh-entry[aria-pressed=true] .dh-visit {background:var(--ha); color:var(--hb); font-weight:600}
.dm-history .dh-key {display:flex; flex-wrap:wrap; align-items:center; gap:5px 17px; font-weight:500; font-size:12px; line-height:1.4; color:var(--hl); padding:12px clamp(12px,3.6cqi,40px) clamp(12px,2.7cqi,23px);}
.dm-history .dh-key span {display:flex; align-items:center; gap:7px}
.dm-history .dh-key span::before {content:""; width:8px; height:8px; border-radius:50%; background:var(--ha)}
.dm-history .dh-key .dh-reference::before {background:var(--hp); border-radius:1px; transform:rotate(45deg)}
.dm-history .dh-key .dh-region::before {background:transparent; border:1.5px solid var(--hr); outline:1px solid var(--hr); outline-offset:2px}
.dm-history .dh-key .dh-pan {margin-inline-start:auto; font-size:11px}
.dm-history .dh-key em {display:none; font-style:normal; font-weight:700; color:var(--hi)}
.dm-history .dh-key .dh-pan::before {content:"↔"; background:none; width:auto; height:auto}
@container (max-width:640px){
  .dm-history .dh-readouts {display:none}
  .dm-history .dh-key em {display:inline}
  .dm-history .dh-key {font-size:11px; gap:4px 12px}
  .dm-history .dh-key .dh-pan {margin-inline-start:0}
  .dm-history .dh-stage {--gap:12px;--row:36px}
}
`

const displayNumber = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 8 })
function format(question, answer) {
  if (answer.state !== 'value') return answer.state === 'missing' ? 'Missing' : 'Withheld'
  if (question.type === 'boolean') return answer.value ? 'Yes' : 'No'
  if (question.type === 'choice') return question.options.find(o => o.value === answer.value).label
  return displayNumber.format(answer.value)
}

function portrait(parent, region, answer, tone, back) {
  const doc = parent.ownerDocument
  const canvas = doc.createElement('canvas')
  canvas.width = canvas.height = 0
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '-64 -10 128 224')
  const draw = (type, attrs) => {
    const item = doc.createElementNS(svg.namespaceURI, type)
    for (const [k,v] of Object.entries(attrs)) item.setAttribute(k, v)
    svg.append(item)
  }
  for (const r of [22,31,44]) {
    draw('ellipse',{cx:0, cy:199, rx:r, ry:r/5, fill:'none', stroke:tone, opacity:1-r/54,'stroke-width':.8})
  }
  if (region && answer.state === 'value') {
    const centre = {cx:100 * region.x * (back ? -1 : 1), cy:100 - 100 * region.y}
    const size = 4 + answer.value * 1.1
    if (answer.value > 0) {
      draw('circle',{...centre,r:size+6,fill:'var(--hr)',opacity:.16})
      draw('circle',{...centre,r:size,fill:'var(--hr)','fill-opacity':.35,stroke:'var(--hr)','stroke-width':1.5})
    }
    draw('circle',{...centre,r:3.7,fill:answer.value > 0 ? 'var(--hr)' : 'var(--hb)',stroke:'var(--hb)','stroke-width':3})
    draw('circle',{...centre,r:3.7,fill:'none',stroke:'var(--hr)','stroke-width':1.6})
  }
  parent.setAttribute('aria-hidden','true')
  parent.append(canvas, svg)
  return canvas
}

/** Draw an ordered sequence of independent reports. No dates or estimated values. */
export function historyView({root, projection, question, visit, baseline = -1, colors, selectVisit, regions = {}}) {
  const {questions,visits} = projection
  const q = questions[question]
  const numeric = q.type === 'number' || q.type === 'scale'
  const region = regions?.[q.id]
  const back = !!(region && region.z < 0)
  const comparison = baseline !== visit && visits[baseline]
  const current = visits[visit]
  const add = (parent,tag,cls,value) => {
    const node = root.ownerDocument.createElement(tag)
    if (cls) node.className = cls
    if (value != null) node.textContent = value
    parent.append(node)
    return node
  }
  const frame = add(root,'div','dm-history')
  const violet = colors.accent === '#5b359e'
  const hues = {current:colors.accent, base:colors.dark?'#ceaeff':violet?'#046656':'#7043a0', rest:colors.dark?'#9dbbd7':'#405e7a'}
  const theme = {ha:hues.current,hp:hues.base,hi:colors.ink,hb:colors.background,hr:colors.warm || (colors.dark?'#ffc398':'#a84716')}
  for (const [key,value] of Object.entries(theme)) frame.style.setProperty('--'+key,value)
  const scope=root.getRootNode()
  const sheet=new CSSStyleSheet()
  sheet.replaceSync(css)
  scope.adoptedStyleSheets=[...scope.adoptedStyleSheets,sheet]
  const header = add(frame,'div','dh-heading')
  const heading = add(header,'div')
  const unit = q.type === 'scale' ? q.min + ' to ' + q.max : q.unit
  add(heading,'p','dh-kicker',[q.section,unit,back?'Back view':''].filter(Boolean).join(' / '))
  add(heading,'h2','dh-title',q.text)
  const reads = add(header,'div','dh-readouts')
  const read = (v,kind) => {
    const block = add(reads,'div','dh-'+kind)
    add(block,'span','',v.label)
    add(block,'strong','',format(q,v.answers[q.id]))
  }
  if (comparison) read(comparison,'base')
  read(current,'current')
  const stage = add(frame,'div',numeric?'dh-stage':'dh-stage dh-discrete')
  if (numeric) {
    const axis = add(stage,'div','dh-axis')
    axis.setAttribute('aria-hidden','true')
    const scale = add(axis,'div')
    const range = q.max - q.min
    for (const ratio of [0,.5,1]) {
      const label = displayNumber.format(q.max - ratio * range)
      if (label.length > 4) stage.style.setProperty('--axis','50px')
      add(scale,'span','',label).style.top = ratio * 100+'%'
    }
    const ref = comparison && comparison.answers[q.id]
    if (ref && ref.state === 'value') {
      stage.style.setProperty('--guide','1px dashed var(--hp)')
      stage.style.setProperty('--compare',100 * (q.max - ref.value) / range+'%')
    }
  } else stage.style.paddingInline = '3%'
  const strip = add(stage,'div','dh-strip')
  const track = add(strip,'div','dh-track')
  track.setAttribute('role','group')
  track.setAttribute('aria-label','Select a visit. Left and right arrows move through the reports.')
  const minColumn = q.type === 'choice' ? 123 : visits.length > 99 ? 94 : 74
  const light = lightFigure(back)
  const images = new Map()
  // Bound canvas memory to the visible run even for a long series of visits.
  const paint = (canvas,visible) => {
    if (visible && !canvas.width) {
      canvas.width = W
      canvas.height = H
      const ctx = canvas.getContext('2d')
      if (ctx) ctx.putImageData(images.get(canvas.closest('button').dataset.kind),0,0)
    } else if (!visible && canvas.width) canvas.width = canvas.height = 0
  }
  const inView = visits.length > 16 ? new IntersectionObserver(items => {
    for (const item of items) paint(item.target,item.isIntersecting)
  },{root:strip,rootMargin:'0px 160px'}) : null
  const level = a => 100 * (a.value - q.min) / (q.max - q.min) + '%'
  const buttons = visits.map((v,i) => {
    const kind = i === visit ? 'current' : i === baseline ? 'base' : 'rest'
    const answer = v.answers[q.id]
    const value = format(q,answer)
    const b = add(track,'button','dh-entry' + (answer.state === 'value' ? '' : ' dh-gap'))
    b.type = 'button'
    b.dataset.kind = kind
    b.dataset.answerState = answer.state
    b.setAttribute('aria-pressed',String(i === visit))
    b.setAttribute('aria-label',[v.label,kind === 'base'?'Comparison':'',q.text,value,answer.state === 'value' && q.unit ? q.unit : ''].filter(Boolean).join('. '))
    b.style.setProperty('--hc',hues[kind])
    b.style.setProperty('--level',numeric && answer.state === 'value' ? level(answer) : '0%')
    const figure = add(b,'span','dh-figure')
    if (!images.has(kind)) images.set(kind,figureImage(light,hues[kind],colors.dark))
    const canvas = portrait(figure,region,answer,hues[kind],back)
    if (inView) inView.observe(canvas)
    else paint(canvas,true)
    const plot = add(b,'span','dh-plot')
    if (numeric && answer.state === 'value') {
      add(plot,'span','dh-mark')
      add(plot,'span','dh-pin')
    }
    add(plot,'span','dh-value',value)
    add(b,'span','dh-visit',v.label)
    return b
  })
  const key = add(frame,'div','dh-key')
  const selectedKey = add(key,'span','',current.label + ' selected')
  add(selectedKey,'em','',format(q,current.answers[q.id]))
  if (comparison) {
    const comparisonKey = add(key,'span','dh-reference',comparison.label + ' comparison')
    add(comparisonKey,'em','',format(q,comparison.answers[q.id]))
  }
  if (region) add(key,'span','dh-region','Ring size shows the reported value')
  const hint = add(key,'span','dh-pan','Scroll for more visits')
  const reveal = () => {
    if (!frame.isConnected) return
    const count = Math.max(1,Math.floor(strip.clientWidth / minColumn))
    track.style.setProperty('--col',100 / count + '%')
    const overflow = strip.scrollWidth > strip.clientWidth + 1
    hint.hidden = !overflow
    hint.style.display = overflow ? 'flex':'none'
    const b = buttons[visit]
    strip.scrollLeft = b.offsetLeft - Math.floor(count / 2) * b.getBoundingClientRect().width
  }
  const observer = new ResizeObserver(reveal)
  observer.observe(strip)
  reveal()

  let drag = null, skipClick = false
  strip.addEventListener('pointerdown', e => {
    skipClick = false
    if (e.pointerType !== 'mouse' || e.button !== 0 || strip.scrollWidth <= strip.clientWidth) return
    drag = {x:e.clientX, start:strip.scrollLeft}
  })
  strip.addEventListener('pointermove', e => {
    if (!drag || !(e.buttons & 1)) return
    if (Math.abs(e.clientX - drag.x) > 5) {
      strip.setPointerCapture(e.pointerId)
      skipClick = true
    }
    if (skipClick) strip.scrollLeft = drag.start + drag.x - e.clientX
  })
  for (const event of ['pointerup','pointercancel','lostpointercapture']) {
    strip.addEventListener(event,() => { drag = null })
  }
  track.addEventListener('click', e => {
    if (skipClick && e.detail) return
    const i = buttons.indexOf(e.target.closest('button'))
    if (i !== -1 && i !== visit) selectVisit(i)
  })
  track.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const i = buttons.indexOf(e.target)
    if (i === -1) return
    const requested = {ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:buttons.length-1}[e.key]
    if (typeof requested !== 'number') return
    e.preventDefault()
    e.stopPropagation()
    if (!buttons[requested]) return
    buttons[requested].focus()
    if (requested !== visit) selectVisit(requested)
  })
  return () => {
    observer.disconnect()
    inView?.disconnect()
    scope.adoptedStyleSheets=scope.adoptedStyleSheets.filter(s=>s!==sheet)
    frame.remove()
  }
}
