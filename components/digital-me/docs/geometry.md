# The human figure

The same neutral, stylised mannequin stands in every visit. Its silhouette, expression and proportions never respond to answers. The form is a visual reference for exploring the data. It does not represent anyone's body or medical state.

## Source

This is an original Digital Me sculpture. Its inputs are hand-authored cross-sections, shapes and offsets in [sculpt.py](../tools/sculpt.py). The generator blends elliptical sections into a continuous suit, including individually shaped hands, a simplified face and booted feet. It uses no scans, third-party characters, inherited classroom meshes, textures, images or participant measurements.

The generator mirrors one half, extracts the contour with VTK Flying Edges, smooths it and reduces triangle density where surfaces are flat. Vertex positions are quantised, ordered spatially by Morton code and stored as coordinate deltas. Triangle indices are encoded as offsets. The resulting [numeric module](../site/viewer/geometry-data.js) is bundled with the viewer. It requires no separate asset request.

## Viewer contract

Call `humanGeometry()` from [geometry.js](../site/viewer/geometry.js) for a new indexed Three.js BufferGeometry. The caller owns the material and must call `dispose()` on the geometry when its last use ends. Positions and smooth normals are local to each instance. When sampling particles, weight triangles by area so the denser topology around the face and hands does not bias the distribution.

| Property | Value |
| --- | --- |
| Coordinate convention | Y up, front towards positive Z |
| Height | 2 viewer units, soles at −1 and crown at +1 |
| Bounds in X and Z | approximately ±0.491 and −0.158 to +0.204 |
| Surface | 13,452 vertices, 40,350 edges and 26,900 triangles |
| Module | 368,900 bytes before bundling |
| Positions, normals and index | 484,248 bytes in the three typed arrays combined |

The buffer count excludes engine overhead, additional scene objects, GPU copies and any sampled point clouds. This iteration has one fixed pose, body shape and level of detail. The facial relief and folded hands are simplified at close zoom. No clinical or anatomical accuracy is claimed.

## Rebuild or check

The regular site build uses the committed module. The optional offline generator was tested on Python 3.12.16 with NumPy 2.3.5, SciPy 1.17.0 and VTK 9.3.1. From the project root, verify the topology and compare the generated asset byte for byte.

```sh
OPENBLAS_NUM_THREADS=1 VTK_SMP_MAX_THREADS=4 python3 tools/sculpt.py --check
```

To edit the sculpt, change the sections and offsets, then run the same command without `--check` to regenerate the module. The generator checks edge pairing, winding, connectivity, Euler characteristic and non-degenerate quantised faces. Floating-point operations and decimation order may differ across platforms or library versions. Inspect the silhouette in front, three-quarter, profile and rear views before accepting any change.
