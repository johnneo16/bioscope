import { AdditiveBlending, Color, NormalBlending, ShaderMaterial } from 'three'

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
