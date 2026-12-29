import { formatCoordinates } from './labels'
import type { Region, Side, Vec3 } from './types'

export const SIDES: { id: Side; label: string }[] = [
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'both', label: 'Both' },
]

/** One drawn copy of a region. `side` is null for a region that exists only once. */
export interface Face {
  side: 'left' | 'right' | null
  region: Region
}

const flip = ([x, y, z]: Vec3): Vec3 => [-x, y, z]
const cache = new WeakMap<Region, { left: Face; right: Face }>()

function bothFaces(region: Region) {
  let faces = cache.get(region)
  if (!faces) {
    const mirrored: Region = {
      ...region,
      anchor: flip(region.anchor),
      pathways: region.pathways.map((p) => ({ ...p, points: p.points.map(flip) })),
    }
    const [left, right] = region.anchor[0] > 0 ? [region, mirrored] : [mirrored, region]
    faces = { left: { side: 'left', region: left }, right: { side: 'right', region: right } }
    cache.set(region, faces)
  }
  return faces
}

/** The copies to draw. With no side chosen yet, both are shown. */
export function facesOf(region: Region, side: Side | null): Face[] {
  if (!region.paired) return [{ side: null, region }]
  const { left, right } = bothFaces(region)
  return side === 'left' ? [left] : side === 'right' ? [right] : [left, right]
}

export function placeName(region: Region, side: Side | null): string {
  if (!region.paired || !side) return region.name
  if (side === 'both') return `${region.name}, both sides`
  // "Lungs" is a pair, but one side is the "Left lung".
  return `${side === 'left' ? 'Left' : 'Right'} ${region.name.replace(/s$/, '').toLowerCase()}`
}

export function placeCoordinates(region: Region, side: Side | null) {
  const faces = facesOf(region, side)
  const [x, ...rest] = formatCoordinates(faces[0].region.anchor)
  return [faces.length > 1 ? { ...x, axis: 'Left and right' } : x, ...rest]
}
