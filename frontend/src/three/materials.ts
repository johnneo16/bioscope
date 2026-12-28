import { AdditiveBlending, Color, FrontSide, NormalBlending, ShaderMaterial, Vector3 } from 'three'

interface FresnelOptions {
  color: string
  rim: string
  /** Alpha when facing the camera. */
  base: number
  /** Extra alpha at grazing angles. */
  edge: number
  power?: number
  /** Pull vertices inwards along the normal, in metres. */
  inset?: number
  /** Strength of the horizontal slice lines. */
  slices?: number
  depthWrite?: boolean
}

/** Translucent shell that is clear face-on and bright at the silhouette. */
export function createFresnelMaterial(o: FresnelOptions): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: o.depthWrite ?? false,
    side: FrontSide,
    uniforms: {
      uColor: { value: new Color(o.color) },
      uRim: { value: new Color(o.rim) },
      uBase: { value: o.base },
      uEdge: { value: o.edge },
      uPower: { value: o.power ?? 2.4 },
      uInset: { value: o.inset ?? 0 },
      uSlices: { value: o.slices ?? 0 },
      uOpacity: { value: 1 },
      uFocus: { value: new Vector3() },
      uFocusColor: { value: new Color(o.rim) },
      uFocusAmount: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uInset;
      varying vec3 vNormalView;
      varying vec3 vToEye;
      varying vec3 vBody;
      void main() {
        vBody = position - normal * uInset;
        vec4 view = modelViewMatrix * vec4(vBody, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vToEye = normalize(-view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uRim, uFocus, uFocusColor;
      uniform float uBase, uEdge, uPower, uSlices, uOpacity, uFocusAmount;
      varying vec3 vNormalView;
      varying vec3 vToEye;
      varying vec3 vBody;
      void main() {
        vec3 n = normalize(vNormalView);
        float rim = pow(1.0 - abs(dot(n, normalize(vToEye))), uPower);
        float light = 0.55 + 0.45 * dot(n, normalize(vec3(-0.35, 0.75, 0.55)));
        vec3 color = mix(uColor * light, uRim, rim);
        float alpha = uBase + rim * uEdge;

        float slice = vBody.y / 0.02;
        float line = 1.0 - min(abs(fract(slice) - 0.5) / fwidth(slice), 1.0);
        alpha += line * uSlices;

        vec3 toFocus = vBody - uFocus;
        float focus = exp(-dot(toFocus, toFocus) / 0.0075) * uFocusAmount;
        color = mix(color, uFocusColor, min(focus * 1.4, 1.0));
        alpha += focus * 0.22;

        gl_FragColor = vec4(color, clamp(alpha * uOpacity, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
  })
}

/** Dashes that flow along a TubeGeometry; `uProgress` draws it in from the source. */
export function createPathMaterial(color: string, dashes: number, halo: boolean): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // Pathways read as an overlay, so they stay visible behind organs.
    depthTest: false,
    blending: halo ? AdditiveBlending : NormalBlending,
    uniforms: {
      uColor: { value: new Color(color) },
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uDashes: { value: dashes },
      uHalo: { value: halo ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vToEye;
      void main() {
        vUv = uv;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vToEye = normalize(-view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime, uProgress, uDashes, uHalo;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vToEye;
      void main() {
        if (vUv.x > uProgress) discard;
        float facing = abs(dot(normalize(vNormalView), normalize(vToEye)));
        float phase = fract(vUv.x * uDashes - uTime);
        float dash = smoothstep(0.0, 0.12, phase) * (1.0 - smoothstep(0.55, 0.7, phase));
        float core = 0.28 + 0.72 * dash;
        float halo = pow(facing, 2.5) * (0.12 + 0.2 * dash);
        gl_FragColor = vec4(uColor, mix(core, halo, uHalo));
        #include <colorspace_fragment>
      }`,
  })
}
