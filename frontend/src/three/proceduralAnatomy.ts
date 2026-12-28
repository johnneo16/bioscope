import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Matrix4,
  Quaternion,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Vec3 } from '../lib/types'
import { blend, capsule, carve, ellipsoid, meshSdf, mirror, type Sdf } from './sdf'

/** Everything the scene draws. A .glb loader has to return this same shape. */
export interface AnatomyParts {
  skin: BufferGeometry
  skeleton: BufferGeometry
  vessels: BufferGeometry
  nerves: BufferGeometry
  /** Keyed by region id, so each organ can be picked. */
  organs: Record<string, BufferGeometry>
}

// Body space: metres, 1.75 m tall, feet on y = 0, +x patient left, +z anterior.

function merge(parts: BufferGeometry[]): BufferGeometry {
  const plain = parts.map((g) => {
    const p = g.index ? g.toNonIndexed() : g
    for (const name of Object.keys(p.attributes))
      if (name !== 'position' && name !== 'normal') p.deleteAttribute(name)
    return p
  })
  return mergeGeometries(plain)
}

const curve = (points: Vec3[]) => new CatmullRomCurve3(points.map((p) => new Vector3(...p)))

function tube(points: Vec3[], radius: number, segments = 28): BufferGeometry {
  return new TubeGeometry(curve(points), segments, radius, 7)
}

const flip = (points: Vec3[]): Vec3[] => points.map(([x, y, z]) => [-x, y, z])
const bothSides = (points: Vec3[], radius: number, segments?: number) => [
  tube(points, radius, segments),
  tube(flip(points), radius, segments),
]

function bone(a: Vec3, b: Vec3, r: number): BufferGeometry[] {
  const from = new Vector3(...a)
  const to = new Vector3(...b)
  const dir = to.clone().sub(from)
  const shaft = new CylinderGeometry(r * 0.72, r * 0.72, dir.length(), 10)
  shaft.applyMatrix4(
    new Matrix4().compose(
      from.clone().add(to).multiplyScalar(0.5),
      new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize()),
      new Vector3(1, 1, 1),
    ),
  )
  const cap = (p: Vector3) => new SphereGeometry(r * 1.12, 12, 10).translate(p.x, p.y, p.z)
  return [shaft, cap(from), cap(to)]
}

const boneBoth = (a: Vec3, b: Vec3, r: number) => [
  ...bone(a, b, r),
  ...bone([-a[0], a[1], a[2]], [-b[0], b[1], b[2]], r),
]

function buildSkin(): BufferGeometry {
  const head = blend(
    0.03,
    ellipsoid([0, 1.632, -0.004], [0.074, 0.096, 0.092]),
    ellipsoid([0, 1.568, 0.03], [0.05, 0.05, 0.056]),
  )
  const face = blend(
    0.024,
    carve(0.03, head, ellipsoid([0.03, 1.626, 0.094], [0.018, 0.011, 0.014])),
    capsule([0, 1.63, 0.08], [0, 1.594, 0.095], 0.005, 0.009),
    ellipsoid([0.074, 1.612, -0.006], [0.009, 0.027, 0.016]),
  )
  const torso = blend(
    0.06,
    ellipsoid([0, 1.245, 0], [0.152, 0.2, 0.108]),
    ellipsoid([0, 1.05, 0.004], [0.131, 0.14, 0.088]),
    ellipsoid([0, 0.925, -0.004], [0.15, 0.105, 0.1]),
    capsule([0, 1.388, -0.012], [0.14, 1.388, -0.012], 0.055, 0.05),
  )
  const torsoDetail = blend(
    0.03,
    torso,
    ellipsoid([0.074, 1.305, 0.062], [0.076, 0.055, 0.045]),
    ellipsoid([0.072, 0.87, -0.058], [0.078, 0.082, 0.066]),
    capsule([0.02, 1.46, -0.035], [0.15, 1.408, -0.02], 0.04, 0.035),
  )
  const neck = capsule([0, 1.55, -0.012], [0, 1.42, -0.02], 0.053, 0.06)
  const arm = blend(
    0.022,
    ellipsoid([0.188, 1.38, -0.01], [0.055, 0.062, 0.055]),
    capsule([0.2, 1.36, -0.01], [0.25, 1.1, -0.012], 0.047, 0.035),
    ellipsoid([0.262, 1.045, -0.002], [0.04, 0.075, 0.042]),
    capsule([0.252, 1.09, -0.01], [0.3, 0.86, 0.026], 0.035, 0.0225),
  )
  const hand = blend(
    0.012,
    ellipsoid([0.308, 0.8, 0.035], [0.017, 0.052, 0.036]),
    ...[-0.026, -0.009, 0.009, 0.026].map((dz, i) =>
      capsule(
        [0.312, 0.765, 0.036 + dz],
        [0.314, [0.7, 0.688, 0.684, 0.692][i], 0.042 + dz * 1.15],
        0.0102,
        0.0086,
      ),
    ),
    capsule([0.304, 0.81, 0.062], [0.298, 0.752, 0.086], 0.011, 0.008),
  )
  const leg = blend(
    0.03,
    capsule([0.09, 0.88, 0], [0.098, 0.5, 0.006], 0.082, 0.05),
    capsule([0.098, 0.5, 0.004], [0.104, 0.085, -0.016], 0.047, 0.031),
    ellipsoid([0.1, 0.365, -0.022], [0.05, 0.1, 0.05]),
    capsule([0.104, 0.043, -0.032], [0.118, 0.03, 0.11], 0.034, 0.025),
    ellipsoid([0.12, 0.022, 0.12], [0.042, 0.02, 0.05]),
  )
  const body = blend(
    0.035,
    torsoDetail,
    neck,
    face,
    leg,
    arm,
  )
  return meshSdf(mirror(blend(0.018, body, hand)), [-0.38, -0.02, -0.17], [0.38, 1.76, 0.21], 0.0065)
}

function buildSkeleton(): BufferGeometry {
  const parts: BufferGeometry[] = []

  const spine = curve([
    [0, 0.955, -0.062],
    [0, 1.03, -0.042],
    [0, 1.12, -0.052],
    [0, 1.25, -0.078],
    [0, 1.36, -0.07],
    [0, 1.44, -0.042],
    [0, 1.545, -0.02],
  ])
  for (let i = 0; i < 24; i++) {
    const p = spine.getPointAt(i / 23)
    const s = 1 - i * 0.021
    parts.push(
      new CylinderGeometry(0.0185 * s, 0.0185 * s, 0.0175, 14).translate(p.x, p.y, p.z),
      new BoxGeometry(0.007, 0.011, 0.028 * s).translate(p.x, p.y - 0.004, p.z - 0.027 * s),
      new BoxGeometry(0.058 * s, 0.007, 0.009).translate(p.x, p.y, p.z - 0.014),
    )
  }

  for (let i = 0; i < 12; i++) {
    const y = 1.41 - i * 0.0262
    const bulge = Math.sqrt(Math.max(0.12, 1 - ((y - 1.225) / 0.215) ** 2))
    const w = 0.13 * bulge
    const d = 0.086 * bulge
    const reach = i < 7 ? 0.93 : i < 10 ? 0.8 : 0.48
    const drop = 0.035 + i * 0.006
    const points: Vec3[] = []
    for (let s = 0; s <= 12; s++) {
      const a = 0.16 + (s / 12) * Math.PI * reach
      points.push([
        w * Math.sin(a),
        y - (drop * (1 - Math.cos(a))) / 2,
        -d * Math.cos(a) - 0.002,
      ])
    }
    parts.push(...bothSides(points, 0.0044, 30))
  }
  parts.push(
    new BoxGeometry(0.034, 0.125, 0.009).translate(0, 1.3, 0.083),
    new BoxGeometry(0.048, 0.035, 0.01).translate(0, 1.372, 0.074),
    ...bothSides([[0.018, 1.392, 0.066], [0.07, 1.405, 0.05], [0.12, 1.418, 0.012], [0.172, 1.41, -0.008]], 0.0058),
  )

  const scapula = mirror(
    blend(
      0.012,
      ellipsoid([0.1, 1.315, -0.092], [0.042, 0.062, 0.006]),
      capsule([0.07, 1.352, -0.1], [0.165, 1.4, -0.045], 0.006),
    ),
  )
  parts.push(meshSdf(scapula, [-0.19, 1.22, -0.13], [0.19, 1.43, 0], 0.005))

  // A thin bowl opened at the front and base, plus a ring on each side below it.
  const bowl = ellipsoid([0, 0.945, 0.002], [0.132, 0.092, 0.082])
  const ring: Sdf = (x, y, z) => {
    const px = x - 0.05
    const py = (y - 0.866) * 0.9
    const pz = z - 0.026 + px * 0.35
    return Math.hypot(Math.hypot(px, py) - 0.027, pz) - 0.0085
  }
  const pelvis = mirror(
    blend(
      0.014,
      carve(
        0.008,
        (x, y, z) => Math.abs(bowl(x, y, z)) - 0.0065,
        ellipsoid([0, 0.985, 0.085], [0.108, 0.115, 0.085]),
        (_x, y) => 1.012 - y,
        (_x, y) => y - 0.872,
      ),
      ring,
      ellipsoid([0, 0.935, -0.068], [0.036, 0.06, 0.016]),
      ellipsoid([0.098, 0.905, 0.004], [0.026, 0.028, 0.026]),
    ),
  )
  parts.push(meshSdf(pelvis, [-0.16, 0.81, -0.1], [0.16, 1.04, 0.07], 0.006))

  const skull = mirror(
    carve(
      0.008,
      blend(
        0.02,
        ellipsoid([0, 1.638, -0.006], [0.063, 0.082, 0.079]),
        ellipsoid([0, 1.575, 0.04], [0.034, 0.028, 0.034]),
        capsule([0.044, 1.585, 0.01], [0.014, 1.543, 0.062], 0.009),
      ),
      ellipsoid([0.027, 1.622, 0.07], [0.017, 0.0155, 0.036]),
      ellipsoid([0, 1.588, 0.078], [0.009, 0.015, 0.026]),
    ),
  )
  parts.push(meshSdf(skull, [-0.08, 1.51, -0.1], [0.08, 1.74, 0.1], 0.0055))

  parts.push(
    ...boneBoth([0.182, 1.385, -0.01], [0.249, 1.1, -0.012], 0.0125),
    ...boneBoth([0.243, 1.085, -0.006], [0.293, 0.868, 0.01], 0.0075),
    ...boneBoth([0.262, 1.085, 0.002], [0.303, 0.868, 0.036], 0.0075),
    ...boneBoth([0.098, 0.895, 0], [0.098, 0.505, 0.004], 0.0175),
    ...boneBoth([0.094, 0.475, 0.004], [0.1, 0.095, -0.01], 0.0145),
    ...boneBoth([0.118, 0.465, -0.012], [0.12, 0.1, -0.02], 0.0068),
    ...boneBoth([0.104, 0.04, -0.045], [0.112, 0.05, 0.01], 0.016),
  )
  for (const x of [1, -1])
    parts.push(new SphereGeometry(0.02, 12, 10).scale(1, 1.1, 0.6).translate(x * 0.098, 0.492, 0.044))
  for (let i = 0; i < 4; i++) {
    const dz = -0.026 + i * 0.0173
    parts.push(...boneBoth([0.306, 0.838, 0.032 + dz * 0.6], [0.313, 0.705, 0.041 + dz * 1.12], 0.0038))
    parts.push(...boneBoth([0.1 + i * 0.009, 0.045, 0.02], [0.097 + i * 0.015, 0.022, 0.135 - i * 0.008], 0.0046))
  }
  return merge(parts)
}

function buildOrgans(): Record<string, BufferGeometry> {
  const heartBody = blend(
    0.02,
    ellipsoid([0.018, 1.268, 0.036], [0.038, 0.036, 0.032]),
    ellipsoid([0.04, 1.242, 0.046], [0.027, 0.028, 0.024]),
    capsule([0.045, 1.232, 0.048], [0.058, 1.216, 0.051], 0.017, 0.011),
    ellipsoid([-0.008, 1.296, 0.024], [0.021, 0.024, 0.021]),
    ellipsoid([0.034, 1.298, 0.016], [0.021, 0.02, 0.02]),
  )
  const heart = blend(
    0.008,
    heartBody,
    capsule([0.012, 1.295, 0.03], [0.004, 1.342, 0.026], 0.0115, 0.011),
    capsule([0.004, 1.342, 0.026], [0.018, 1.36, 0.004], 0.011),
    capsule([0.018, 1.36, 0.004], [0.028, 1.338, -0.022], 0.0105, 0.0095),
    capsule([0.022, 1.295, 0.034], [0.034, 1.33, 0.018], 0.0095, 0.0085),
    capsule([-0.018, 1.3, 0.018], [-0.02, 1.35, 0.012], 0.0085),
  )

  const lung = carve(
    0.012,
    blend(
      0.03,
      ellipsoid([0.078, 1.255, -0.008], [0.046, 0.092, 0.066]),
      ellipsoid([0.066, 1.335, -0.01], [0.034, 0.066, 0.046]),
    ),
    ellipsoid([0.066, 1.135, 0.01], [0.09, 0.062, 0.095]),
    ellipsoid([0.015, 1.26, 0.03], [0.044, 0.056, 0.046]),
  )
  // A shallow groove along the oblique fissure makes the lobes readable.
  const lungs = mirror((x, y, z) => {
    const fissure = (y - 1.262 + (z + 0.008) * 0.75) / 0.0065
    return lung(x, y, z) + 0.0045 * Math.exp(-fissure * fissure)
  })

  const liver = carve(
    0.012,
    blend(
      0.035,
      ellipsoid([-0.07, 1.142, 0.016], [0.058, 0.05, 0.06]),
      ellipsoid([-0.018, 1.156, 0.034], [0.055, 0.03, 0.04]),
      capsule([0.0, 1.16, 0.038], [0.036, 1.165, 0.04], 0.02, 0.012),
    ),
    ellipsoid([-0.03, 1.09, 0.02], [0.075, 0.034, 0.06]),
  )
  const gallbladder = capsule([-0.066, 1.112, 0.054], [-0.07, 1.093, 0.066], 0.009, 0.012)

  const stomach = blend(
    0.02,
    capsule([0.026, 1.182, -0.004], [0.044, 1.168, 0.006], 0.01, 0.018),
    ellipsoid([0.064, 1.162, 0.004], [0.032, 0.032, 0.03]),
    capsule([0.068, 1.15, 0.012], [0.058, 1.102, 0.036], 0.029, 0.026),
    capsule([0.058, 1.102, 0.036], [0.016, 1.084, 0.046], 0.026, 0.016),
    capsule([0.016, 1.084, 0.046], [-0.012, 1.092, 0.036], 0.015, 0.011),
  )

  const kidneys = mirror(
    carve(
      0.012,
      ellipsoid([0.064, 1.045, -0.046], [0.026, 0.05, 0.021]),
      ellipsoid([0.036, 1.045, -0.04], [0.015, 0.018, 0.03]),
    ),
  )

  return {
    heart: meshSdf(heart, [-0.06, 1.18, -0.05], [0.1, 1.39, 0.1], 0.0042),
    lungs: meshSdf(lungs, [-0.145, 1.13, -0.095], [0.145, 1.42, 0.08], 0.0048),
    liver: meshSdf(blend(0.004, liver, gallbladder), [-0.145, 1.06, -0.06], [0.07, 1.215, 0.1], 0.0045),
    stomach: meshSdf(stomach, [-0.04, 1.05, -0.045], [0.115, 1.215, 0.085], 0.0042),
    kidneys: meshSdf(kidneys, [-0.105, 0.98, -0.08], [0.105, 1.11, -0.01], 0.0038),
  }
}

function buildVessels(): BufferGeometry {
  return merge([
    tube([[0.028, 1.338, -0.022], [0.016, 1.27, -0.045], [0.008, 1.16, -0.03], [0.004, 1.06, -0.016], [0, 1.0, -0.018]], 0.0078),
    tube([[-0.018, 1.27, 0.0], [-0.02, 1.16, -0.02], [-0.018, 1.06, -0.012], [-0.014, 1.0, -0.018]], 0.0075),
    ...bothSides([[0.002, 1.004, -0.018], [0.04, 0.95, 0.006], [0.078, 0.87, 0.032], [0.09, 0.7, 0.012], [0.094, 0.5, -0.018], [0.1, 0.3, -0.018], [0.104, 0.09, -0.004]], 0.0046, 60),
    ...bothSides([[0.012, 1.356, 0.008], [0.026, 1.43, 0.008], [0.034, 1.51, 0.012], [0.034, 1.57, 0.016]], 0.004),
    ...bothSides([[0.014, 1.36, 0.006], [0.08, 1.402, 0.008], [0.158, 1.37, 0.0], [0.212, 1.24, -0.004], [0.244, 1.1, 0.002], [0.29, 0.88, 0.026]], 0.0038, 50),
    ...bothSides([[0.004, 1.055, -0.016], [0.026, 1.05, -0.028], [0.046, 1.046, -0.042]], 0.0038, 12),
  ])
}

function buildNerves(): BufferGeometry {
  const parts: BufferGeometry[] = []
  const cerebrum = blend(
    0.02,
    ellipsoid([0.026, 1.655, -0.004], [0.034, 0.05, 0.066]),
    ellipsoid([0.024, 1.605, -0.045], [0.028, 0.02, 0.026]),
    capsule([0, 1.61, -0.015], [0, 1.56, -0.024], 0.014, 0.009),
  )
  // Folds: a small wave pressed into the surface reads as gyri through the shell.
  const brain = mirror(
    (x, y, z) =>
      cerebrum(x, y, z) +
      0.0034 * Math.abs(Math.sin(y * 210 + Math.sin(z * 95) * 1.6) * Math.cos(z * 150 + x * 120)),
  )
  parts.push(meshSdf(brain, [-0.075, 1.54, -0.09], [0.075, 1.72, 0.08], 0.0042))

  const cord: Vec3[] = [
    [0, 1.57, -0.024],
    [0, 1.5, -0.048],
    [0, 1.44, -0.06],
    [0, 1.36, -0.088],
    [0, 1.25, -0.096],
    [0, 1.12, -0.07],
    [0, 1.04, -0.06],
  ]
  parts.push(tube(cord, 0.0055, 60))

  // Brachial plexus: five roots converge, then split into the arm nerves.
  const roots = [1.486, 1.468, 1.45, 1.432, 1.414]
  roots.forEach((y, i) => {
    parts.push(...bothSides([[0.004, y, -0.056], [0.035, y - 0.006, -0.036], [0.085, 1.425 - i * 0.004, -0.012], [0.148, 1.388 - i * 0.003, 0.0]], 0.0019, 20))
  })
  parts.push(
    ...bothSides([[0.148, 1.386, 0], [0.206, 1.27, 0.006], [0.246, 1.11, 0.008], [0.29, 0.9, 0.03], [0.306, 0.78, 0.045]], 0.0024, 44),
    ...bothSides([[0.148, 1.38, 0], [0.2, 1.25, -0.014], [0.242, 1.1, -0.03], [0.288, 0.9, 0.0], [0.31, 0.77, 0.014]], 0.0022, 44),
    ...bothSides([[0.148, 1.386, 0], [0.216, 1.29, -0.034], [0.266, 1.13, -0.004], [0.296, 0.94, 0.038]], 0.0022, 44),
  )

  for (let i = 0; i < 10; i++) {
    const y = 1.392 - i * 0.03
    const bulge = Math.sqrt(Math.max(0.2, 1 - ((y - 1.225) / 0.215) ** 2))
    const points: Vec3[] = []
    for (let s = 0; s <= 8; s++) {
      const a = 0.1 + (s / 8) * Math.PI * 0.82
      points.push([0.134 * bulge * Math.sin(a), y - 0.03 * (1 - Math.cos(a)), -0.092 * bulge * Math.cos(a)])
    }
    parts.push(...bothSides(points, 0.0013, 22))
  }

  parts.push(
    // Vagus and phrenic nerves
    ...bothSides([[0.018, 1.56, -0.015], [0.03, 1.46, 0.002], [0.022, 1.36, 0.014], [0.012, 1.24, -0.012], [0.02, 1.16, 0.006]], 0.0016),
    ...bothSides([[0.02, 1.47, -0.03], [0.042, 1.41, 0.01], [0.05, 1.3, 0.012], [0.052, 1.2, 0.012]], 0.0014),
    // Femoral and sciatic
    ...bothSides([[0.004, 1.06, -0.056], [0.045, 0.99, -0.02], [0.082, 0.88, 0.04], [0.094, 0.7, 0.042], [0.09, 0.52, 0.036]], 0.0021, 44),
    ...bothSides([[0.004, 0.99, -0.07], [0.05, 0.91, -0.07], [0.086, 0.8, -0.045], [0.096, 0.52, -0.032], [0.1, 0.3, -0.03], [0.102, 0.07, -0.012]], 0.0031, 60),
  )
  return merge(parts)
}

let cached: AnatomyParts | null = null

export function getProceduralAnatomy(): AnatomyParts {
  cached ??= {
    skin: buildSkin(),
    skeleton: buildSkeleton(),
    vessels: buildVessels(),
    nerves: buildNerves(),
    organs: buildOrgans(),
  }
  return cached
}
