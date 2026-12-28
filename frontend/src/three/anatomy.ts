import { useGLTF } from '@react-three/drei'
import { useMemo } from 'react'
import { BufferAttribute, BufferGeometry, Mesh, type Object3D, Points } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Built by scripts/build-anatomy.mjs from open data. Credits: public/anatomy/ATTRIBUTION.md.
// Body space: metres, 1.75 m tall, feet on y = 0, +x patient left, +z anterior.
const FILES = ['/anatomy/body.glb', '/anatomy/nerves-lungs.glb']

const ORGANS = ['heart', 'lungs', 'liver', 'stomach', 'kidneys'] as const
const TISSUES = ['skin', 'skeleton', 'muscles', 'vessels', 'brain', 'nerves'] as const
export type DotLayer = (typeof ORGANS)[number] | (typeof TISSUES)[number]

export interface AnatomyParts {
  dots: Record<DotLayer, BufferGeometry>
  /** Surfaces keyed by region id, so each organ can be picked and lit. */
  organs: Record<string, BufferGeometry>
}

/** Unpacks quantized attributes into body space, and adds one constant or random value per vertex. */
function unpack(object: Mesh | Points, extra: string, value: () => number): BufferGeometry {
  const source = object.geometry
  const out = new BufferGeometry()
  for (const name of ['position', 'normal']) {
    const from = source.getAttribute(name)
    const data = new Float32Array(from.count * 3)
    for (let i = 0; i < from.count; i++) data.set([from.getX(i), from.getY(i), from.getZ(i)], i * 3)
    out.setAttribute(name, new BufferAttribute(data, 3))
  }
  const count = source.getAttribute('position').count
  out.setAttribute(extra, new BufferAttribute(Float32Array.from({ length: count }, value), 1))
  if (source.index) out.setIndex(Array.from(source.index.array))
  return out.applyMatrix4(object.matrixWorld)
}

export function useAnatomy(): AnatomyParts {
  const files = useGLTF(FILES, false, true)
  return useMemo(() => {
    const found = new Map<string, Object3D>()
    for (const { scene } of files) {
      scene.updateMatrixWorld(true)
      scene.traverse((node) => {
        if (node instanceof Mesh || node instanceof Points) found.set(node.name, node)
      })
    }
    const get = (name: string) => {
      const node = found.get(name)
      if (!(node instanceof Mesh || node instanceof Points)) throw new Error(`The anatomy files have no "${name}"`)
      return node
    }
    const surface = (name: string, tone = 0) => unpack(get(name), 'aTone', () => tone)
    return {
      dots: Object.fromEntries(
        [...TISSUES, ...ORGANS].map((name) => [name, unpack(get(`${name}_dots`), 'aSeed', Math.random)]),
      ) as AnatomyParts['dots'],
      organs: {
        ...Object.fromEntries(ORGANS.map((name) => [name, surface(name)])),
        heart: mergeGeometries([surface('heart'), surface('heart_vessels', 1)]),
      },
    }
  }, [files])
}

useGLTF.preload(FILES, false, true)
