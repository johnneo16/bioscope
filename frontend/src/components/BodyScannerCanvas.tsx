import { CameraControls, Html } from '@react-three/drei'
import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { Component, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  AdditiveBlending,
  Box3,
  CatmullRomCurve3,
  Color,
  type Group,
  MathUtils,
  type Mesh,
  type MeshBasicMaterial,
  type PerspectiveCamera,
  type ShaderMaterial,
  TubeGeometry,
  Vector3,
} from 'three'
import { LEVELS } from '../lib/labels'
import type { Pathway, Region, Vec3 } from '../lib/types'
import { type AnatomyParts, getProceduralAnatomy } from '../three/proceduralAnatomy'
import { createFresnelMaterial, createPathMaterial } from '../three/materials'
import { useGltfAnatomy } from '../three/useGltfAnatomy'
import { type Preset, useSelectedRegion, useStore } from '../store'

const GLB_URL: string | undefined = import.meta.env.VITE_BODY_GLB_URL
const FOV = 30
const DESKTOP = 1024

/** Opacity of each tissue at depth 0 (skin), 1 (msk), 2 (organs) and 3 (neural). */
const DEPTH_CURVES = {
  skin: [1, 0.62, 0.5, 0.42],
  muscle: [0, 1, 0.16, 0.08],
  skeleton: [0.05, 1, 0.2, 0.12],
  organs: [0.42, 0.26, 1, 0.16],
  vessels: [0.05, 0.1, 0.85, 0.12],
  nerves: [0.03, 0.12, 0.14, 1],
}

function sampleCurve(curve: number[], depth: number): number {
  const i = Math.min(Math.floor(depth), curve.length - 2)
  return MathUtils.lerp(curve[i], curve[i + 1], depth - i)
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Space covered by panels, in CSS pixels, so the camera can centre on what is left. */
function insetsFor(width: number, height: number, hasRegion: boolean) {
  // With a region open, the top strip stays free for the emergency banner.
  if (width >= DESKTOP) return { left: 256, right: 400, top: hasRegion ? 136 : 24, bottom: 72 }
  return { left: 0, right: 0, top: 112, bottom: hasRegion ? height * 0.5 : height * 0.36 }
}

/** Selected regions take the triage colour, so the 3D view and the panel agree. */
function useAccent(): string {
  return useStore((s) => LEVELS[s.analysis?.triage.level ?? 'routine'].color)
}

function useRegionPointer(id: string | undefined) {
  const hover = useStore((s) => s.hover)
  const select = useStore((s) => s.select)
  if (!id) return {}
  return {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation()
      if (e.pointerType === 'mouse') hover(id)
    },
    onPointerOut: () => {
      if (useStore.getState().hoveredId === id) hover(null)
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation()
      // Releasing an orbit drag over an organ is not a click.
      if (e.delta <= 6) select(id)
    },
  }
}

function Organ({
  id,
  geometry,
  layer,
}: {
  id: string
  geometry: AnatomyParts['skin']
  layer: { current: Record<keyof typeof DEPTH_CURVES, number> }
}) {
  const known = useStore((s) => s.graph?.regions.some((r) => r.id === id) ?? false)
  const accent = useAccent()
  const pointer = useRegionPointer(known ? id : undefined)
  const material = useMemo(
    () =>
      createFresnelMaterial({
        color: '#4C7391',
        rim: '#A9D8F2',
        base: 0.5,
        edge: 0.5,
        power: 2,
        depthWrite: true,
      }),
    [],
  )
  const target = useMemo(() => ({ color: new Color(), rim: new Color() }), [])

  useFrame((_, dt) => {
    const { selectedId, hoveredId } = useStore.getState()
    const active = selectedId === id
    const hovered = hoveredId === id
    target.color.set(active ? accent : hovered ? '#38BDF8' : '#4C7391')
    target.rim.set(active ? '#FFFFFF' : hovered ? '#E0F4FF' : '#A9D8F2')
    const t = 1 - Math.exp(-dt * 9)
    const u = material.uniforms
    u.uColor.value.lerp(target.color, t)
    u.uRim.value.lerp(target.rim, t)
    const floor = active ? 0.95 : hovered ? 0.8 : 0
    const opacity = Math.max(layer.current.organs * (selectedId && !active ? 0.62 : 1), floor)
    u.uOpacity.value = MathUtils.lerp(u.uOpacity.value, opacity, t)
    // A faint organ must not punch a hole in the bones and nerves behind it.
    material.depthWrite = u.uOpacity.value > 0.5
  })

  return <mesh geometry={geometry} material={material} renderOrder={1} {...pointer} />
}

function RegionMarker({ region }: { region: Region }) {
  const pointer = useRegionPointer(region.id)
  const group = useRef<Group>(null)
  const ring = useRef<Mesh>(null)
  const active = useStore((s) => s.selectedId === region.id)
  const hovered = useStore((s) => s.hoveredId === region.id)
  const quiet = useStore((s) => s.selectedId !== null)
  const accent = useAccent()
  const color = active ? accent : '#38BDF8'
  const still = useMemo(reducedMotion, [])

  useFrame(({ camera, clock }) => {
    group.current?.quaternion.copy(camera.quaternion)
    if (!ring.current) return
    const wave = active && !still ? (clock.elapsedTime * 0.7) % 1 : 0
    ring.current.scale.setScalar(1 + wave * 1.1)
    const mat = ring.current.material as MeshBasicMaterial
    mat.opacity = active ? 0.95 * (1 - wave) : hovered ? 1 : quiet ? 0.28 : 0.75
  })

  return (
    <group position={region.anchor}>
      <group ref={group}>
        <mesh renderOrder={12} raycast={() => null}>
          <circleGeometry args={[0.0042, 20]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={active || hovered || !quiet ? 1 : 0.4}
            depthTest={false}
          />
        </mesh>
        <mesh ref={ring} renderOrder={12} raycast={() => null}>
          <ringGeometry args={[0.0088, 0.0104, 36]} />
          <meshBasicMaterial color={color} transparent depthTest={false} />
        </mesh>
      </group>
      <mesh {...pointer}>
        <sphereGeometry args={[0.02, 12, 10]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {(hovered || active) && (
        <Html zIndexRange={[15, 0]} style={{ pointerEvents: 'none' }}>
          <div className="canvas-label" data-active={active || undefined}>
            <strong>{region.name}</strong>
            {hovered && !active && <span>{region.subtitle}</span>}
          </div>
        </Html>
      )}
    </group>
  )
}

const projected = new Vector3()

function ReferralPath({ path, color, delay }: { path: Pathway; color: string; delay: number }) {
  const end = useRef<Group>(null)
  const pulse = useRef<Mesh>(null)
  const label = useRef<HTMLDivElement>(null)
  const start = useRef<number | null>(null)
  const [arrived, setArrived] = useState(false)
  const still = useMemo(reducedMotion, [])

  const { core, halo, tip } = useMemo(() => {
    const curve = new CatmullRomCurve3(path.points.map((p) => new Vector3(...p)), false, 'centripetal')
    const segments = Math.max(24, Math.round(curve.getLength() * 160))
    return {
      core: new TubeGeometry(curve, segments, 0.0025, 8),
      halo: new TubeGeometry(curve, segments, 0.0105, 10),
      tip: { point: path.points.at(-1)!, dashes: Math.max(4, Math.round(curve.getLength() / 0.032)) },
    }
  }, [path])
  const materials = useMemo(
    () => [createPathMaterial(color, tip.dashes, false), createPathMaterial(color, tip.dashes, true)],
    // Colour changes are applied below, so the draw-in does not restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tip],
  )

  useEffect(() => {
    for (const m of materials) m.uniforms.uColor.value.set(color)
  }, [color, materials])
  useEffect(
    () => () => {
      core.dispose()
      halo.dispose()
      for (const m of materials) m.dispose()
    },
    [core, halo, materials],
  )

  useFrame(({ camera, clock, size }) => {
    start.current ??= clock.elapsedTime
    const t = still ? 1 : MathUtils.clamp((clock.elapsedTime - start.current - delay) / 0.95, 0, 1)
    const progress = 1 - (1 - t) ** 3
    for (const m of materials) {
      m.uniforms.uProgress.value = progress
      if (!still) m.uniforms.uTime.value = clock.elapsedTime * 0.85
    }
    if (progress > 0.97 && !arrived) setArrived(true)
    end.current?.quaternion.copy(camera.quaternion)
    if (label.current) {
      // Open towards the left when the label would run under a panel or off screen.
      const x = ((projected.set(...tip.point).project(camera).x + 1) / 2) * size.width
      const edge = size.width - insetsFor(size.width, size.height, true).right
      label.current.dataset.flip = String(x + 14 + label.current.offsetWidth > edge)
    }
    if (pulse.current) {
      const wave = still ? 0.3 : (clock.elapsedTime * 0.8 + delay) % 1
      pulse.current.scale.setScalar(0.5 + wave * 1.5)
      ;(pulse.current.material as MeshBasicMaterial).opacity = 0.8 * (1 - wave)
    }
  })

  return (
    <group>
      <mesh geometry={halo} material={materials[1]} renderOrder={9} raycast={() => null} />
      <mesh geometry={core} material={materials[0]} renderOrder={10} raycast={() => null} />
      {arrived && (
        <group position={tip.point}>
          <group ref={end}>
            <mesh renderOrder={11} raycast={() => null}>
              <circleGeometry args={[0.0062, 20]} />
              <meshBasicMaterial color={color} transparent depthTest={false} />
            </mesh>
            <mesh ref={pulse} renderOrder={11} raycast={() => null}>
              <ringGeometry args={[0.014, 0.016, 40]} />
              <meshBasicMaterial color={color} transparent depthTest={false} blending={AdditiveBlending} />
            </mesh>
          </group>
          <Html zIndexRange={[14, 0]} style={{ pointerEvents: 'none' }}>
            <div ref={label} className="canvas-label canvas-label--zone">{path.zone}</div>
          </Html>
        </group>
      )}
    </group>
  )
}

function Anatomy({ parts }: { parts: AnatomyParts }) {
  const regions = useStore((s) => s.graph?.regions)
  const selected = useSelectedRegion()
  const accent = useAccent()

  const mats = useMemo(
    () => ({
      skin: createFresnelMaterial({ color: '#12293B', rim: '#7DD3FC', base: 0.1, edge: 0.92, power: 2.3 }),
      muscle: createFresnelMaterial({
        color: '#1C3A50',
        rim: '#5FA8CC',
        base: 0.05,
        edge: 0.3,
        power: 1.7,
        inset: 0.009,
        slices: 0.1,
      }),
      skeleton: createFresnelMaterial({ color: '#8FA6B8', rim: '#EAF4FB', base: 0.42, edge: 0.55, power: 1.6 }),
      vessels: createFresnelMaterial({ color: '#4F86A8', rim: '#BAE6FD', base: 0.4, edge: 0.4, power: 1.6 }),
      nerves: createFresnelMaterial({ color: '#7CC7EC', rim: '#F0FAFF', base: 0.55, edge: 0.45, power: 1.4 }),
    }),
    [],
  )
  useEffect(() => () => Object.values(mats).forEach((m: ShaderMaterial) => m.dispose()), [mats])

  const depth = useRef(useStore.getState().depth)
  const layer = useRef(
    Object.fromEntries(Object.keys(DEPTH_CURVES).map((k) => [k, 0])) as Record<
      keyof typeof DEPTH_CURVES,
      number
    >,
  )
  const still = useMemo(reducedMotion, [])

  useFrame((_, dt) => {
    const goal = useStore.getState().depth
    depth.current = still ? goal : MathUtils.damp(depth.current, goal, 5.5, dt)
    for (const key of Object.keys(DEPTH_CURVES) as (keyof typeof DEPTH_CURVES)[])
      layer.current[key] = sampleCurve(DEPTH_CURVES[key], depth.current)

    for (const [key, material] of Object.entries(mats)) {
      material.uniforms.uOpacity.value = layer.current[key as keyof typeof mats]
    }
    const focus = mats.skin.uniforms
    focus.uFocusAmount.value = MathUtils.damp(focus.uFocusAmount.value, selected ? 1 : 0, 6, dt)
    if (selected) {
      focus.uFocus.value.lerp(new Vector3(...selected.anchor), 1 - Math.exp(-dt * 8))
      focus.uFocusColor.value.lerp(new Color(accent), 1 - Math.exp(-dt * 8))
    }
  })

  return (
    <group>
      {Object.entries(parts.organs).map(([id, geometry]) => (
        <Organ key={id} id={id} geometry={geometry} layer={layer} />
      ))}
      <mesh geometry={parts.vessels} material={mats.vessels} renderOrder={2} raycast={() => null} />
      <mesh geometry={parts.skeleton} material={mats.skeleton} renderOrder={3} raycast={() => null} />
      <mesh geometry={parts.nerves} material={mats.nerves} renderOrder={4} raycast={() => null} />
      <mesh geometry={parts.skin} material={mats.muscle} renderOrder={5} raycast={() => null} />
      <mesh geometry={parts.skin} material={mats.skin} renderOrder={6} raycast={() => null} />

      {regions?.map((region) => <RegionMarker key={region.id} region={region} />)}
      {selected?.pathways.map((path, i) => (
        <ReferralPath key={`${selected.id}/${path.id}`} path={path} color={accent} delay={0.25 + i * 0.16} />
      ))}
    </group>
  )
}

const ProceduralModel = () => <Anatomy parts={getProceduralAnatomy()} />
const GltfModel = ({ url }: { url: string }) => <Anatomy parts={useGltfAnatomy(url)} />

/** A missing or malformed .glb falls back to the built-in body. */
class ModelBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.warn('Could not use VITE_BODY_GLB_URL, showing the built-in body instead.', error)
  }
  render() {
    return this.state.failed ? <ProceduralModel /> : this.props.children
  }
}

const PRESETS: Record<Preset, { min: Vec3; max: Vec3; from: Vec3 }> = {
  anterior: { min: [-0.36, 0, 0], max: [0.36, 1.76, 0], from: [0, 0.03, 1] },
  posterior: { min: [-0.36, 0, 0], max: [0.36, 1.76, 0], from: [0, 0.03, -1] },
  thorax: { min: [-0.24, 1.0, 0], max: [0.24, 1.52, 0], from: [0.12, 0.06, 1] },
}
const REGION_VIEWS: Record<Region['view'], Vec3> = {
  anterior: [0.2, 0.08, 1],
  posterior: [0.24, 0.12, -1],
  left: [0.85, 0.1, 0.75],
}

function CameraRig() {
  const controls = useRef<CameraControls>(null)
  const { gl, scene, camera, size } = useThree()
  const view = useStore((s) => s.view)
  const nonce = useStore((s) => s.viewNonce)
  const regions = useStore((s) => s.graph?.regions)
  const hasRegion = useStore((s) => s.selectedId !== null)
  const setCapture = useStore((s) => s.setCapture)
  const first = useRef(true)

  useEffect(() => {
    const rig = controls.current
    if (!rig) return
    const box = new Box3()
    let from: Vec3
    if (view.kind === 'preset') {
      const p = PRESETS[view.id]
      box.set(new Vector3(...p.min), new Vector3(...p.max))
      from = p.from
    } else {
      const region = regions?.find((r) => r.id === view.id)
      if (!region) return
      for (const p of [region.anchor, ...region.pathways.flatMap((x) => x.points)])
        box.expandByPoint(new Vector3(...p))
      box.expandByScalar(0.09)
      from = REGION_VIEWS[region.view]
    }

    const inset = insetsFor(size.width, size.height, hasRegion)
    const freeW = size.width - inset.left - inset.right
    const freeH = size.height - inset.top - inset.bottom
    const extent = box.getSize(new Vector3())
    const center = box.getCenter(new Vector3())
    // Metres per pixel needed to fit the box into the uncovered area.
    const scale = Math.max(extent.y / (freeH * 0.94), Math.max(extent.x, 0.3) / (freeW * 0.86))
    const distance = MathUtils.clamp(
      (scale * size.height) / (2 * Math.tan(MathUtils.degToRad(FOV / 2))),
      0.8,
      8,
    )
    const eye = new Vector3(...from).normalize().multiplyScalar(distance).add(center)
    const animate = !first.current && !reducedMotion()
    first.current = false
    void rig.setLookAt(eye.x, eye.y, eye.z, center.x, center.y, center.z, animate)
    void rig.setFocalOffset(
      ((inset.right - inset.left) / 2) * scale,
      ((inset.bottom - inset.top) / 2) * scale,
      0,
      animate,
    )
  }, [view, nonce, regions, hasRegion, size.width, size.height])

  useEffect(() => {
    setCapture(() => {
      gl.render(scene, camera)
      const inset = insetsFor(size.width, size.height, true)
      const ratio = gl.domElement.width / size.width
      const w = size.width - inset.left - inset.right
      const h = size.height - inset.top - inset.bottom
      const side = Math.min(w, h)
      const out = document.createElement('canvas')
      out.width = out.height = 720
      const ctx = out.getContext('2d')
      if (!ctx) return null
      ctx.fillStyle = '#07090D'
      ctx.fillRect(0, 0, 720, 720)
      ctx.drawImage(
        gl.domElement,
        (inset.left + (w - side) / 2) * ratio,
        (inset.top + (h - side) / 2) * ratio,
        side * ratio,
        side * ratio,
        0,
        0,
        720,
        720,
      )
      return out.toDataURL('image/jpeg', 0.9)
    })
    return () => setCapture(null)
  }, [gl, scene, camera, size.width, size.height, setCapture])

  return (
    <CameraControls
      ref={controls}
      camera={camera as PerspectiveCamera}
      minDistance={0.5}
      maxDistance={9}
      minPolarAngle={0.25}
      maxPolarAngle={Math.PI - 0.35}
      smoothTime={0.42}
      draggingSmoothTime={0.1}
      dollySpeed={0.6}
    />
  )
}

export function BodyScannerCanvas() {
  const hovered = useStore((s) => s.hoveredId !== null)
  return (
    <div
      className="absolute inset-0"
      style={{ cursor: hovered ? 'pointer' : 'grab' }}
      role="img"
      aria-label="3D body. Every region can also be opened from the region list."
    >
      <Canvas flat dpr={[1, 2]} camera={{ fov: FOV, near: 0.05, far: 30, position: [0, 0.9, 4] }}>
        <color attach="background" args={['#07090D']} />
        <ModelBoundary>
          <Suspense fallback={null}>
            {GLB_URL ? <GltfModel url={GLB_URL} /> : <ProceduralModel />}
          </Suspense>
        </ModelBoundary>
        <CameraRig />
      </Canvas>
    </div>
  )
}
