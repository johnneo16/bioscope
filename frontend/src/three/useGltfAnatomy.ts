import { useGLTF } from '@react-three/drei'
import { useMemo } from 'react'
import { BufferAttribute, BufferGeometry, Matrix4, Mesh } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { type AnatomyParts, getProceduralAnatomy } from './proceduralAnatomy'

/**
 * Swap-in point for BodyParts3D / Z-Anatomy exports.
 *
 * Set VITE_BODY_GLB_URL and the scene uses that file. A mesh is assigned by its
 * own name or any parent's name; the first match below wins. Parts that the file
 * lacks fall back to the procedural ones. The file must be Y-up, facing +Z.
 */
const NAME_MAP: [part: string, pattern: RegExp][] = [
  ['heart', /heart|ventricle|atrium|myocard/i],
  ['lungs', /lung|pulmonary lobe/i],
  ['liver', /liver|hepat|gallbladder/i],
  ['stomach', /stomach|gastr/i],
  ['kidneys', /kidney|renal/i],
  ['vessels', /aorta|artery|vein|vena|vascular/i],
  ['nerves', /nerve|neural|brain|spinal.?cord|plexus/i],
  ['skeleton', /bone|skelet|skull|rib|vertebra|sternum|clavicle|scapula|pelvis|femur|tibia|humerus/i],
  ['skin', /skin|body|integument/i],
]
const ORGANS = ['heart', 'lungs', 'liver', 'stomach', 'kidneys']
const HEIGHT = 1.75

function partFor(mesh: Mesh): string | null {
  for (let node: Mesh['parent'] = mesh; node; node = node.parent) {
    const hit = NAME_MAP.find(([, pattern]) => pattern.test(node!.name))
    if (hit) return hit[0]
  }
  return null
}

/** Plain position + normal geometry in world space, so any two can be merged. */
function bake(mesh: Mesh): BufferGeometry {
  const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
  const position = source.getAttribute('position')
  const out = new BufferGeometry()
  const data = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++)
    data.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3)
  out.setAttribute('position', new BufferAttribute(data, 3))
  const normal = source.getAttribute('normal')
  if (normal) {
    const normals = new Float32Array(normal.count * 3)
    for (let i = 0; i < normal.count; i++)
      normals.set([normal.getX(i), normal.getY(i), normal.getZ(i)], i * 3)
    out.setAttribute('normal', new BufferAttribute(normals, 3))
  } else {
    out.computeVertexNormals()
  }
  return out.applyMatrix4(mesh.matrixWorld)
}

export function useGltfAnatomy(url: string): AnatomyParts {
  const { scene } = useGLTF(url)
  return useMemo(() => {
    scene.updateMatrixWorld(true)
    const buckets: Record<string, BufferGeometry[]> = {}
    scene.traverse((node) => {
      if (!(node instanceof Mesh)) return
      const part = partFor(node)
      if (part) (buckets[part] ??= []).push(bake(node))
    })
    const merged = Object.fromEntries(
      Object.entries(buckets).map(([part, list]) => [part, mergeGeometries(list)]),
    )

    // Fit to body space: feet on the floor, centred, 1.75 m tall.
    const reference = merged.skin ?? merged.skeleton
    if (!reference) throw new Error('The .glb has no mesh named like skin, body or skeleton')
    reference.computeBoundingBox()
    const { min, max } = reference.boundingBox!
    const s = HEIGHT / (max.y - min.y)
    const fit = new Matrix4()
      .makeScale(s, s, s)
      .multiply(new Matrix4().makeTranslation(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2))
    for (const geometry of Object.values(merged)) geometry.applyMatrix4(fit)

    const fallback = getProceduralAnatomy()
    return {
      skin: merged.skin ?? fallback.skin,
      skeleton: merged.skeleton ?? fallback.skeleton,
      vessels: merged.vessels ?? fallback.vessels,
      nerves: merged.nerves ?? fallback.nerves,
      organs: Object.fromEntries(ORGANS.map((id) => [id, merged[id] ?? fallback.organs[id]])),
    }
  }, [scene])
}
