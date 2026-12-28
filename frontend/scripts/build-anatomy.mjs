// Builds public/anatomy/*.glb from open anatomy data. Only needed to change the model.
//
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 draco3dgltf meshoptimizer
//   node scripts/build-anatomy.mjs <bodyparts3d folder> <z-anatomy folder>
//
// Sources, licences and credits: public/anatomy/ATTRIBUTION.md
import { readFileSync, statSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { join } from 'node:path'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { prune, quantize } from '@gltf-transform/functions'
import draco from 'draco3dgltf'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'

const [bpDir, zaDir] = process.argv.slice(2)
if (!zaDir) throw new Error('Usage: build-anatomy.mjs <bodyparts3d folder> <z-anatomy folder>')
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco.createDecoderModule(),
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
})

// BodyParts3D is 1.7297 m tall. Body space is 1.75 m, feet on y = 0, +z front.
const SCALE = 1.75 / 1.7297412
// Z-Anatomy sits this much lower than BodyParts3D (measured on the kidneys, liver and trachea).
const Z_ANATOMY_LIFT = 0.008

const atlas = JSON.parse(readFileSync(join(bpDir, 'atlas.json'), 'utf8'))
const chunks = atlas.chunks.map((c) => {
  const b = gunzipSync(readFileSync(join(bpDir, `${c.url.split('/').pop()}.gz`)))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
})

function fromBodyParts(test) {
  return atlas.parts.filter(test).map((p) => ({
    position: new Float32Array(chunks[p.chunk], p.positions, p.vertexCount * 3).map((v) => v * SCALE),
    normal: Float32Array.from(new Int16Array(chunks[p.chunk], p.normals, p.vertexCount * 3), (v) => v / 32767),
    index: new Uint32Array(chunks[p.chunk], p.indices, p.indexCount),
  }))
}

async function fromZAnatomy(file, test) {
  const root = (await io.read(join(zaDir, file))).getRoot()
  const out = []
  for (const node of root.listNodes()) {
    if (!node.getMesh() || !test(node.getExtras().za_name ?? node.getName(), node)) continue
    const m = node.getWorldMatrix()
    const mirrored =
      m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0
    for (const prim of node.getMesh().listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const nor = prim.getAttribute('NORMAL')
      const n = pos.getCount()
      const position = new Float32Array(n * 3)
      const normal = new Float32Array(n * 3)
      const v = [0, 0, 0]
      for (let i = 0; i < n; i++) {
        pos.getElement(i, v)
        for (let k = 0; k < 3; k++)
          position[i * 3 + k] =
            (m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k] + (k === 1 ? Z_ANATOMY_LIFT : 0)) * SCALE
        nor.getElement(i, v)
        const w = [0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2])
        const length = Math.hypot(...w) || 1
        for (let k = 0; k < 3; k++) normal[i * 3 + k] = w[k] / length
      }
      const index = Uint32Array.from(prim.getIndices().getArray())
      if (mirrored) for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]]
      out.push({ position, normal, index })
    }
  }
  return out
}

/** Simplifies each part on its own, so thin nerves and small bones survive, then joins them. */
function join3d(parts, ratio) {
  const position = []
  const normal = []
  const index = []
  let base = 0
  for (const p of parts) {
    const target = Math.max(60, Math.floor((p.index.length * ratio) / 3) * 3)
    const [kept] =
      ratio < 1 && p.index.length > target
        ? MeshoptSimplifier.simplify(p.index, p.position, 3, target, 0.02)
        : [p.index]
    const map = new Map()
    for (const old of kept) {
      let next = map.get(old)
      if (next === undefined) {
        next = base++
        map.set(old, next)
        for (let k = 0; k < 3; k++) {
          position.push(p.position[old * 3 + k])
          normal.push(p.normal[old * 3 + k])
        }
      }
      index.push(next)
    }
  }
  return { position: new Float32Array(position), normal: new Float32Array(normal), index: new Uint32Array(index) }
}

/** Small seeded generator, so a rebuild gives the same dots. */
let state = 7
function random() {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Spreads dots evenly over the surfaces. Their order is random, so any prefix is an even, sparser scan. */
function scatter(parts, count) {
  const cumulative = []
  const where = []
  let area = 0
  for (const p of parts)
    for (let i = 0; i < p.index.length; i += 3) {
      const [a, b, c] = [p.index[i] * 3, p.index[i + 1] * 3, p.index[i + 2] * 3]
      const u = [0, 1, 2].map((k) => p.position[b + k] - p.position[a + k])
      const v = [0, 1, 2].map((k) => p.position[c + k] - p.position[a + k])
      area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
      cumulative.push(area)
      where.push([p, a, b, c])
    }
  const position = new Float32Array(count * 3)
  const normal = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const goal = random() * area
    let lo = 0
    let hi = cumulative.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (cumulative[mid] < goal) lo = mid + 1
      else hi = mid
    }
    const [p, a, b, c] = where[lo]
    let u = random()
    let v = random()
    if (u + v > 1) [u, v] = [1 - u, 1 - v]
    const mix = (from, k) => from[a + k] * (1 - u - v) + from[b + k] * u + from[c + k] * v
    const n = [0, 1, 2].map((k) => mix(p.normal, k))
    const length = Math.hypot(...n) || 1
    for (let k = 0; k < 3; k++) {
      position[i * 3 + k] = mix(p.position, k)
      normal[i * 3 + k] = n[k] / length
    }
  }
  return { position, normal }
}

/** `dots` writes a point cloud called `<name>_dots`; `surface` keeps that share of the triangles. */
async function write(file, copyright, layers) {
  const doc = new Document()
  doc.getRoot().getAsset().copyright = copyright
  const buffer = doc.createBuffer()
  const scene = doc.createScene()
  const add = (name, g) => {
    const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
    const prim = doc
      .createPrimitive()
      .setAttribute('POSITION', accessor('VEC3', g.position))
      .setAttribute('NORMAL', accessor('VEC3', g.normal))
    if (g.index) prim.setIndices(accessor('SCALAR', g.index))
    else prim.setMode(0)
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)))
    console.log(name.padEnd(16), g.index ? `${g.index.length / 3} triangles` : `${g.position.length / 3} dots`)
  }
  for (const [name, { parts, dots, surface }] of Object.entries(layers)) {
    if (!parts.length) throw new Error(`No source parts for "${name}"`)
    if (dots) add(`${name}_dots`, scatter(parts, dots))
    if (surface) add(name, join3d(parts, surface))
  }
  await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 8, cleanup: false }), prune())
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  await io.write(file, doc)
  console.log(file, (statSync(file).size / 1e6).toFixed(2), 'MB\n')
}

const MUSCLE_AMONG_BONES = /fibularis|iliotibial|tibialis|subscapularis|levator/i
const HEART_VESSEL = /coronary|cardiac vein|anterior interventricular/i
const GREAT_VESSEL = /^(Ascending aorta|Arch of aorta|Pulmonary trunk|Superior vena cava)$/
const LIVER = /^Hepatovenous segment|^Caudate lobe of liver$/
const LEFT_OUT = /penis|testic|scrot|pudendal|genital/i
const vessel = (p) => p.system === 'arterial' || p.system === 'venous'

await write('public/anatomy/body.glb', 'BodyParts3D, © The Database Center for Life Science, CC BY 4.0. Adapted.', {
  skin: { dots: 70000, parts: fromBodyParts((p) => p.name === 'Skin').map(neutralSkin) },
  skeleton: {
    dots: 90000,
    parts: fromBodyParts((p) => p.system === 'skeletal' && !MUSCLE_AMONG_BONES.test(p.name) && !/gingiva/i.test(p.name)),
  },
  muscles: {
    dots: 80000,
    parts: fromBodyParts(
      (p) => (p.system === 'muscular' || (p.system === 'skeletal' && MUSCLE_AMONG_BONES.test(p.name))) && !LEFT_OUT.test(p.name),
    ),
  },
  vessels: {
    dots: 34000,
    parts: fromBodyParts((p) => vessel(p) && !HEART_VESSEL.test(p.name) && !LIVER.test(p.name) && !LEFT_OUT.test(p.name)),
  },
  brain: { dots: 14000, parts: fromBodyParts((p) => p.system === 'nervous') },
  heart: {
    dots: 8000,
    surface: 1,
    parts: fromBodyParts((p) => /^Wall of (ventricle|left atrium|right atrium)$/.test(p.name) || GREAT_VESSEL.test(p.name)),
  },
  heart_vessels: { surface: 0.4, parts: fromBodyParts((p) => vessel(p) && HEART_VESSEL.test(p.name)) },
  liver: { dots: 8000, surface: 0.4, parts: fromBodyParts((p) => LIVER.test(p.name) || p.name === 'Gallbladder') },
  stomach: { dots: 7000, surface: 1, parts: fromBodyParts((p) => p.name === 'Stomach') },
  kidneys: { dots: 5000, surface: 1, parts: fromBodyParts((p) => /^(Left|Right) kidney$/.test(p.name)) },
})

// Z-Anatomy also ships a kidney and an inner ear under non-commercial terms, and brain
// meshes without a stated licence. Everything is picked by name here to keep those out.
const NERVES =
  /(nerves?|nerve\.[lr]|plexus|trunk|cord|root|ganglion|cauda equina|branch|branches)/i
const CRANIAL =
  /facial|glossopharyngeal|hypoglossal|buccal|mental|mylohyoid|alveolar|lingual|trigeminal|maxillary|mandibular|ophthalmic|oculomotor|trochlear|abducens|optic|olfactory|vestibul|cochlea|tympani|petrosal|ciliary|auricul|orbital|nasal|temporal|zygomatic|palatine|nucleus|matter|horn|tract|fasciculus|sensory root|motor root/i
await write(
  'public/anatomy/nerves-lungs.glb',
  'Z-Anatomy, CC BY-SA 4.0. BodyParts3D, The Database Center for Life Science, CC BY-SA 2.1 Japan. Adapted.',
  {
    nerves: {
      dots: 40000,
      parts: await fromZAnatomy('nervous.glb', (name) =>
        name === 'Spinal dura' || (NERVES.test(name) && !CRANIAL.test(name) && !LEFT_OUT.test(name)),
      ),
    },
    lungs: {
      dots: 14000,
      surface: 0.6,
      parts: await fromZAnatomy('visceral.glb', (name) => /^(Inferior|Middle|Superior) lobe of (left|right) lung$/.test(name)),
    },
  },
)

/** Plain groin on the outer surface: this app does not need more detail there. */
function neutralSkin(p) {
  const index = []
  for (let i = 0; i < p.index.length; i += 3) {
    const [x, y, z] = [0, 1, 2].map((k) => (p.position[p.index[i] * 3 + k] + p.position[p.index[i + 1] * 3 + k] + p.position[p.index[i + 2] * 3 + k]) / 3)
    if (Math.abs(x) < 0.045 && y > 0.74 && y < 0.93 && z > 0.02) continue
    index.push(p.index[i], p.index[i + 1], p.index[i + 2])
  }
  return { ...p, index: new Uint32Array(index) }
}
