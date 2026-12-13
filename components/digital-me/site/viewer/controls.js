// Camera manipulation is deliberately independent of the projection and scene.
import * as THREE from 'three'

const {clamp, degToRad} = THREE.MathUtils

export function controls({canvas, camera, invalidate, tap}) {
  const home = camera.position.clone()
  const target = new THREE.Vector3()
  const orbit = new THREE.Spherical().setFromVector3(home)
  const limit = distance => clamp(distance, 0.48, Math.max(10, home.length() * 2))
  const pointers = new Map()
  const listeners = new AbortController()
  const oldAction = canvas.style.touchAction
  canvas.style.touchAction = 'none'

  function draw() {
    orbit.radius = limit(orbit.radius)
    orbit.phi = clamp(orbit.phi, 0.1, Math.PI - 0.1)
    camera.position.setFromSpherical(orbit).add(target)
    camera.lookAt(target)
    camera.updateMatrixWorld()
    invalidate()
  }

  function rotate(dx, dy = 0) {
    orbit.theta -= dx
    orbit.phi -= dy
    draw()
  }

  function zoom(factor) {
    if (!(factor > 0 && Number.isFinite(factor))) return
    orbit.radius /= factor
    draw()
  }

  function focus(position, distance = 1.7) {
    target.copy(position)
    orbit.radius = distance
    draw()
  }

  function reset() {
    target.set(0, 0, 0)
    orbit.setFromVector3(home)
    draw()
  }

  // Keep the point under the fingers in place during a pinch. Each move
  // updates one finger, so the midpoint shifts by half the reported delta.
  function magnify(factor, x, y, dx = 0, dy = 0) {
    const rect = canvas.getBoundingClientRect()
    const px = x - rect.left - rect.width / 2
    const py = rect.top + rect.height / 2 - y
    const k = 2 * Math.tan(degToRad(camera.fov / 2)) / (Math.max(1, rect.height) * camera.zoom)
    const before = orbit.radius
    orbit.radius = limit(before / factor)
    const change = before - orbit.radius
    const movement = new THREE.Vector3(px * change - dx * orbit.radius, py * change + dy * orbit.radius, 0)
    target.addScaledVector(movement.applyQuaternion(camera.quaternion), k).clampLength(0, 1.6)
    draw()
  }

  function pan(dx, dy) {
    magnify(1, 0, 0, dx, dy)
  }

  function listen(type, listener, passive = true) {
    canvas.addEventListener(type, listener, {passive, signal:listeners.signal})
  }

  listen('pointerdown', e => {
    if (e.button !== 0 || pointers.size >= 2) return
    canvas.focus({preventScroll:true})
    const x = e.clientX, y = e.clientY
    if (pointers.size) for (const p of pointers.values()) p.drag = true
    pointers.set(e.pointerId, {x, y, drag:pointers.size > 0})
    canvas.setPointerCapture(e.pointerId)
  })

  listen('pointermove', e => {
    const p = pointers.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    if (!p.drag && Math.hypot(dx, dy) < 5) return
    p.drag = true
    if (pointers.size === 2) {
      const q = Array.from(pointers.values()).find(point => point !== p)
      const before = Math.hypot(p.x - q.x, p.y - q.y)
      const after = Math.hypot(e.clientX - q.x, e.clientY - q.y)
      const factor = before > 8 && after > 8 ? after / before : 1
      magnify(factor, (p.x + q.x) / 2, (p.y + q.y) / 2, dx / 2, dy / 2)
    } else if (e.shiftKey) {
      pan(dx, dy)
    } else {
      const sensitivity = Math.PI / Math.max(250, Math.min(canvas.clientWidth, canvas.clientHeight) * 0.9)
      rotate(dx * sensitivity, dy * sensitivity)
    }
    p.x = e.clientX
    p.y = e.clientY
  })

  function release(id) {
    pointers.delete(id)
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
  }

  listen('pointerup', e => {
    const p = pointers.get(e.pointerId)
    if (!p) return
    release(e.pointerId)
    if (!p.drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) tap(e.clientX, e.clientY)
  })
  listen('pointercancel', e => release(e.pointerId))
  listen('lostpointercapture', e => pointers.delete(e.pointerId))
  listen('wheel', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1)
    magnify(Math.exp(clamp(-pixels * 0.0018, -0.4, 0.4)), e.clientX, e.clientY)
  }, false)

  listen('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
    const step = Math.PI / 15
    const move = (x, y) => e.shiftKey ? pan(x * 32, y * 32) : rotate(x * step, y * step)
    switch (e.key) {
      case 'ArrowLeft':  move(-1, 0); break
      case 'ArrowRight': move(1, 0); break
      case 'ArrowUp':    move(0, -1); break
      case 'ArrowDown':  move(0, 1); break
      case '+': case '=': zoom(1.2); break
      case '-': case '_': zoom(1 / 1.2); break
      case 'Home': case '0': case 'r': case 'R': reset(); break
      default: return
    }
    e.preventDefault()
    e.stopPropagation()
  }, false)

  function dispose() {
    listeners.abort()
    for (const id of pointers.keys()) release(id)
    canvas.style.touchAction = oldAction
  }

  return {rotate, zoom, focus, reset, dispose}
}

// HTML annotations do not appear inside an immersive session. Draw one shared
// label in world space for the point currently under the controller ray.
function vrLabel(scene) {
  const surface = document.createElement('canvas')
  surface.width = 1024
  surface.height = 128
  const context = surface.getContext('2d')
  if (!context) return null
  const texture = new THREE.CanvasTexture(surface)
  texture.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map:texture, toneMapped:false}))
  sprite.position.set(0, 1.17, 0.05)
  sprite.scale.set(1.5, 0.1875, 1)
  scene.add(sprite)
  let last
  return {
    show(anchor) {
      const caption = anchor?.caption || 'Point at a marker to inspect it'
      if (caption === last) return
      last = caption
      context.fillStyle = '#101b30'
      context.fillRect(0, 0, surface.width, surface.height)
      context.textAlign = 'center'
      context.fillStyle = '#f4f9ff'
      context.font = 'bold 47px sans-serif'
      context.fillText(caption, 512, 58, 965)
      context.fillStyle = '#83efdb'
      context.font = '32px sans-serif'
      context.fillText(anchor ? 'Select to return to this answer' : 'Use the headset controls to leave VR', 512, 104)
      texture.needsUpdate = true
    },
    dispose() {
      sprite.removeFromParent()
      texture.dispose()
      sprite.material.dispose()
      surface.width = surface.height = 0
      last = undefined
    }
  }
}

// Called only from an explicit user action. The host pauses its ordinary loop
// first, resumes it in done() and handles a failed request in its catch block.
export async function enterVR({renderer, scene, camera, anchors, activate, done, signal}) {
  const xr = renderer.xr
  if (!globalThis.navigator?.xr || !xr || xr.isPresenting) {
    throw new Error('Immersive VR is unavailable for this view.')
  }
  signal?.throwIfAborted()
  const session = await navigator.xr.requestSession('immersive-vr', {requiredFeatures:['local-floor']})
  if (signal?.aborted) {
    await session.end().catch(() => {})
    signal.throwIfAborted()
  }

  // A separate camera leaves the desktop camera and its orbit target intact.
  // Offset the viewer instead of moving scene elements or recalculating points.
  const rig = new THREE.Group()
  rig.position.set(0, -1.3, 2.2)
  const eyes = camera.clone(false)
  eyes.position.set(0, 0, 0)
  eyes.quaternion.identity()
  eyes.near = 0.04
  rig.add(eyes)
  scene.add(rig)
  const ray = new THREE.Ray()
  const delta = new THREE.Vector3()
  const rayGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(), new THREE.Vector3(0, 0, -1)
  ])
  const controllers = []
  const previouslyEnabled = xr.enabled
  let label
  let selected, stopping = false, finished = false, ready = false

  function point({source, line}) {
    source.updateWorldMatrix(true, false)
    ray.origin.setFromMatrixPosition(source.matrixWorld)
    ray.direction.set(0, 0, -1).transformDirection(source.matrixWorld)
    let hit, nearest = Infinity
    for (const anchor of anchors) {
      const depth = delta.subVectors(anchor.position, ray.origin).dot(ray.direction)
      if (depth <= 0 || depth >= nearest) continue
      const radius = clamp(anchor.r || 0.06, 0.045, 0.18)
      if (ray.distanceSqToPoint(anchor.position) <= radius * radius) {
        hit = anchor
        nearest = depth
      }
    }
    line.scale.z = hit ? nearest : 2.8
    line.material.color.setHex(hit ? 0x80ffcf : 0xb5bfff)
    line.material.opacity = hit ? 1 : 0.45
    return hit
  }

  function finish() {
    if (finished) return
    finished = true
    signal?.removeEventListener('abort', stop)
    session.removeEventListener('end', finish)
    renderer.setAnimationLoop(null)
    for (const {source, line, select} of controllers) {
      source.removeEventListener('select', select)
      source.remove(line)
      line.material.dispose()
      source.removeFromParent()
    }
    rayGeometry.dispose()
    label?.dispose()
    rig.removeFromParent()
    xr.enabled = previouslyEnabled
    if (ready) {
      try {
        if (selected && !signal?.aborted) activate(selected)
      } finally {
        done()
      }
    }
  }

  function stop() {
    if (stopping || finished) return
    stopping = true
    xr.setAnimationLoop(null)
    return session.end().catch(finish)
  }

  try {
    label = vrLabel(scene)
    for (let i = 0; i < 2; i++) {
      const source = xr.getController(i)
      const line = new THREE.Line(rayGeometry, new THREE.LineBasicMaterial({transparent:true}))
      const controller = {source, line, select() {
        if (stopping || finished) return
        selected = point(controller)
        if (selected) stop()
      }}
      source.add(line)
      source.addEventListener('select', controller.select)
      rig.add(source)
      controllers.push(controller)
    }
    xr.enabled = true
    xr.setReferenceSpaceType('local-floor')
    const initialised = xr.setSession(session)
    // Three restores its drawing buffer and pixel ratio before our callback.
    session.addEventListener('end', finish, {once:true})
    await initialised
    if (finished || signal?.aborted) throw new DOMException('VR session closed.', 'AbortError')
    signal?.addEventListener('abort', stop, {once:true})
    xr.setAnimationLoop(() => {
      if (stopping || finished) return
      let hovered
      for (const controller of controllers) if (controller.source.visible) {
        const hit = point(controller)
        if (hit) hovered = hit
      }
      label?.show(hovered)
      renderer.render(scene, eyes)
    })
    ready = true
    return stop
  } catch (error) {
    await stop()
    finish()
    throw error
  }
}
