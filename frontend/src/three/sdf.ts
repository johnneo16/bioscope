import { BufferAttribute, BufferGeometry } from 'three'
import type { Vec3 } from '../lib/types'

/**
 * Signed distance fields plus a surface-nets mesher. Blending simple shapes as
 * distance fields gives one seamless skin, with no visible joins between parts.
 */
export type Sdf = (x: number, y: number, z: number) => number

export function capsule(a: Vec3, b: Vec3, ra: number, rb = ra): Sdf {
  const [ax, ay, az] = a
  const bx = b[0] - ax
  const by = b[1] - ay
  const bz = b[2] - az
  const len2 = bx * bx + by * by + bz * bz || 1
  return (x, y, z) => {
    const px = x - ax
    const py = y - ay
    const pz = z - az
    const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / len2))
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t)
  }
}

export function ellipsoid(c: Vec3, r: Vec3): Sdf {
  return (x, y, z) => {
    const px = (x - c[0]) / r[0]
    const py = (y - c[1]) / r[1]
    const pz = (z - c[2]) / r[2]
    const k0 = Math.hypot(px, py, pz)
    const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2])
    return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1
  }
}

const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}

/** Smoothly joins shapes in order; `k` is the blend radius in metres. */
export function blend(k: number, first: Sdf, ...rest: Sdf[]): Sdf {
  return (x, y, z) => {
    let d = first(x, y, z)
    for (const f of rest) d = smin(d, f(x, y, z), k)
    return d
  }
}

export const carve =
  (k: number, base: Sdf, ...cuts: Sdf[]): Sdf =>
  (x, y, z) => {
    let d = base(x, y, z)
    for (const f of cuts) d = -smin(-d, f(x, y, z), k)
    return d
  }

export const mirror =
  (f: Sdf): Sdf =>
  (x, y, z) =>
    f(Math.abs(x), y, z)

/** Naive surface nets. Blocks far from the surface are skipped. */
export function meshSdf(f: Sdf, min: Vec3, max: Vec3, cell: number): BufferGeometry {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k)
  const values = new Float32Array(nx * ny * nz)

  const B = 6
  const reach = (B * cell * Math.sqrt(3)) / 2
  for (let bk = 0; bk < nz; bk += B)
    for (let bj = 0; bj < ny; bj += B)
      for (let bi = 0; bi < nx; bi += B) {
        const mid = f(
          min[0] + (bi + B / 2) * cell,
          min[1] + (bj + B / 2) * cell,
          min[2] + (bk + B / 2) * cell,
        )
        const skip = Math.abs(mid) > reach * 1.8
        for (let k = bk; k < Math.min(bk + B, nz); k++)
          for (let j = bj; j < Math.min(bj + B, ny); j++)
            for (let i = bi; i < Math.min(bi + B, nx); i++)
              values[at(i, j, k)] = skip
                ? mid
                : f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell)
      }

  const positions: number[] = []
  const vertexOf = new Int32Array(values.length).fill(-1)
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let n = 0
        let sx = 0
        let sy = 0
        let sz = 0
        for (let c = 0; c < 8; c++) {
          const cx = c & 1
          const cy = (c >> 1) & 1
          const cz = c >> 2
          const va = values[at(i + cx, j + cy, k + cz)]
          for (let axis = 0; axis < 3; axis++) {
            if (c & (1 << axis)) continue
            const dx = axis === 0 ? 1 : 0
            const dy = axis === 1 ? 1 : 0
            const dz = axis === 2 ? 1 : 0
            const vb = values[at(i + cx + dx, j + cy + dy, k + cz + dz)]
            if (va < 0 === vb < 0) continue
            const t = va / (va - vb)
            sx += cx + dx * t
            sy += cy + dy * t
            sz += cz + dz * t
            n++
          }
        }
        if (!n) continue
        vertexOf[at(i, j, k)] = positions.length / 3
        positions.push(
          min[0] + (i + sx / n) * cell,
          min[1] + (j + sy / n) * cell,
          min[2] + (k + sz / n) * cell,
        )
      }

  const index: number[] = []
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) index.push(a, c, b, a, d, c)
    else index.push(a, b, c, a, c, d)
  }
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const inside = values[at(i, j, k)] < 0
        const v = (di: number, dj: number, dk: number) => vertexOf[at(i - di, j - dj, k - dk)]
        if (inside !== values[at(i + 1, j, k)] < 0)
          quad(v(0, 1, 1), v(0, 0, 1), v(0, 0, 0), v(0, 1, 0), !inside)
        if (inside !== values[at(i, j + 1, k)] < 0)
          quad(v(1, 0, 1), v(1, 0, 0), v(0, 0, 0), v(0, 0, 1), !inside)
        if (inside !== values[at(i, j, k + 1)] < 0)
          quad(v(1, 1, 0), v(0, 1, 0), v(0, 0, 0), v(1, 0, 0), !inside)
      }

  // Normals from the field itself are smoother than averaged face normals.
  const normals = new Float32Array(positions.length)
  const e = cell * 0.6
  for (let p = 0; p < positions.length; p += 3) {
    const [x, y, z] = [positions[p], positions[p + 1], positions[p + 2]]
    const gx = f(x + e, y, z) - f(x - e, y, z)
    const gy = f(x, y + e, z) - f(x, y - e, z)
    const gz = f(x, y, z + e) - f(x, y, z - e)
    const l = Math.hypot(gx, gy, gz) || 1
    normals.set([gx / l, gy / l, gz / l], p)
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(normals, 3))
  geometry.setIndex(index)
  return geometry
}
