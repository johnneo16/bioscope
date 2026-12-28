import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial, Vector3 } from 'three'
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js'

/** Small seeded generator, so the body has the same grain on every visit. */
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Spreads `count` dots evenly over a surface. */
export function samplePoints(source: BufferGeometry, count: number): BufferGeometry {
  const random = seeded(count)
  const sampler = new MeshSurfaceSampler(new Mesh(source))
  // Present in three.js, but missing from its type definitions.
  ;(sampler as unknown as { setRandomGenerator(fn: () => number): void }).setRandomGenerator(random)
  sampler.build()
  const positions = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const seeds = new Float32Array(count)
  const p = new Vector3()
  const n = new Vector3()
  for (let i = 0; i < count; i++) {
    sampler.sample(p, n)
    p.toArray(positions, i * 3)
    n.toArray(normals, i * 3)
    seeds[i] = random()
  }
  const out = new BufferGeometry()
  out.setAttribute('position', new BufferAttribute(positions, 3))
  out.setAttribute('normal', new BufferAttribute(normals, 3))
  out.setAttribute('aSeed', new BufferAttribute(seeds, 1))
  return out
}

interface PointOptions {
  color: string
  /** Dot diameter in metres. */
  size: number
  /** Alpha of a dot that faces the camera, and of one on the silhouette. */
  base: number
  edge: number
}

/** Additive dots: where tissue overlaps, the scan gets brighter, as on an X-ray. */
export function createPointMaterial(o: PointOptions): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uColor: { value: new Color(o.color) },
      uSize: { value: o.size },
      uBase: { value: o.base },
      uEdge: { value: o.edge },
      uOpacity: { value: 1 },
      /** Device pixels per metre at a distance of one metre. */
      uScale: { value: 1000 },
      uPixelRatio: { value: 1 },
      /** 0 = scattered, 1 = the dots have gathered into the body. */
      uGather: { value: 1 },
      uFocus: { value: new Vector3() },
      uFocusAmount: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uSize, uScale, uPixelRatio, uGather, uBase, uEdge, uFocusAmount;
      uniform vec3 uFocus;
      varying float vAlpha;
      void main() {
        float t = clamp(uGather * 1.6 - aSeed * 0.6, 0.0, 1.0);
        t = 1.0 - pow(1.0 - t, 3.0);
        float angle = aSeed * 251.0;
        vec3 drift = vec3(cos(angle), sin(aSeed * 97.0) * 0.6, sin(angle)) * 0.22 + normal * 0.12;
        vec4 view = modelViewMatrix * vec4(position + drift * (1.0 - t), 1.0);
        gl_Position = projectionMatrix * view;

        float px = uSize * (0.65 + 0.7 * fract(aSeed * 17.0)) * uScale / -view.z;
        float minPx = 1.15 * uPixelRatio;
        gl_PointSize = clamp(px, minPx, 4.0 * uPixelRatio);

        float facing = abs(dot(normalize(normalMatrix * normal), normalize(-view.xyz)));
        float rim = pow(1.0 - facing, 1.8);
        vAlpha = (uBase + uEdge * rim) * (0.45 + 0.55 * fract(aSeed * 43.0)) * t;
        // Dots that would be smaller than a pixel fade instead, so a distant body does not burn out.
        vAlpha *= clamp(pow(px / minPx, 1.6), 0.3, 1.0);

        // Thin the scan in front of the selected organ, so the organ stays clear.
        vec2 toFocus = position.xy - uFocus.xy;
        float near = exp(-dot(toFocus, toFocus) / 0.006);
        vAlpha *= 1.0 - uFocusAmount * (0.08 + 0.55 * near);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float dot_ = 1.0 - smoothstep(0.28, 0.5, d);
        gl_FragColor = vec4(uColor, vAlpha * uOpacity * dot_);
        #include <colorspace_fragment>
      }`,
  })
}

/** Lit, solid tissue for the selected organ, and a faint shell for the others. */
export function createOrganMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    uniforms: {
      uColor: { value: new Color('#9AA3AD') },
      /** 0 = faint shell, 1 = solid and lit. */
      uSolid: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vToEye;
      varying vec3 vBody;
      void main() {
        vBody = position;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalMatrix * normal;
        vToEye = -view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uSolid, uOpacity;
      varying vec3 vNormalView;
      varying vec3 vToEye;
      varying vec3 vBody;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z);
      }

      void main() {
        vec3 n = normalize(vNormalView);
        vec3 eye = normalize(vToEye);
        // Slanted, stretched noise reads as muscle fibre without extra geometry.
        vec3 q = vec3(vBody.x + vBody.y * 0.7, (vBody.y - vBody.x * 0.7) * 0.22, vBody.z) * 420.0;
        float grain = noise(q) * 0.65 + noise(q * 2.3) * 0.35;

        vec3 key = normalize(vec3(-0.45, 0.7, 0.6));
        float diffuse = clamp(dot(n, key) * 0.6 + 0.4, 0.0, 1.0);
        float rim = pow(1.0 - abs(dot(n, eye)), 2.2);
        float gloss = pow(max(dot(n, normalize(key + eye)), 0.0), 34.0);
        vec3 lit = uColor * (0.05 + 0.8 * diffuse * diffuse) * (0.5 + 0.6 * grain);
        lit += uColor * rim * 0.45 + vec3(1.0, 0.97, 0.92) * gloss * 0.32;

        vec3 color = mix(uColor, lit, uSolid);
        float alpha = mix(0.07 + rim * 0.5, 1.0, uSolid);
        gl_FragColor = vec4(color, alpha * uOpacity);
        #include <colorspace_fragment>
      }`,
  })
}
