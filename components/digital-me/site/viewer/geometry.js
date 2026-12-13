// Original Digital Me mannequin. See tools/sculpt.py for the editable source.
import * as THREE from 'three'
import { deltas, triangles } from './geometry-data.js'

/** Create an independent, disposable, indexed surface in viewer coordinates. */
export function humanGeometry() {
  const positions = new Float32Array(deltas.length)
  const indices = new Uint16Array(triangles.length)
  let x = 0, y = 0, z = 0, first = 0
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (x += deltas[i]) / 32767
    positions[i + 1] = (y += deltas[i + 1]) / 32767
    positions[i + 2] = (z += deltas[i + 2]) / 32767
  }
  for (let i = 0; i < indices.length; i += 3) {
    first += triangles[i]
    indices[i] = first
    indices[i + 1] = first + triangles[i + 1]
    indices[i + 2] = first + triangles[i + 2]
  }
  const mesh = new THREE.BufferGeometry()
  mesh.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  mesh.setIndex(new THREE.BufferAttribute(indices, 1))
  mesh.computeVertexNormals()
  mesh.computeBoundingBox()
  mesh.computeBoundingSphere()
  return mesh
}
