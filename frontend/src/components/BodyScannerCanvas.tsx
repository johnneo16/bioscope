import { CameraControls, Html } from '@react-three/drei'
import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { Component, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  AdditiveBlending,
  Box3,
  type BufferGeometry,
  CatmullRomCurve3,
  Color,
  type Group,
  MathUtils,
  type Mesh,
  type MeshBasicMaterial,
  type PerspectiveCamera,
  TubeGeometry,
  Vector3,
} from 'three'
import { LEVELS } from '../lib/labels'
import { DESKTOP, LABEL_ROOM, insetsFor } from '../lib/layout'
import { type Face, facesOf } from '../lib/sides'
import type { Pathway, Region, Vec3 } from '../lib/types'
import { type AnatomyParts, type DotLayer, useAnatomy } from '../three/anatomy'
import { createPathMaterial } from '../three/materials'
import { createOrganMaterial, createPointMaterial } from '../three/pointCloud'
import { useLit, useProfile, useProfileLayout } from '../profile'
import { type Preset, useEntry, useFaces, useStore } from '../store'
import { LeaderDriver, Leaders } from './Leaders'

const FOV = 30
/** Far enough to fit a whole pathway in the strip a phone has left during an emergency. */
const MAX_DISTANCE = 14
/** Metres of body a region view always shows, so labels have clear space beside the torso. */
const MIN_REGION_HEIGHT = 0.8

/** Opacity of each tissue at depth 0 (skin), 1 (msk), 2 (organs) and 3 (neural). */
const DEPTH_CURVES = {
  skin: [1, 0.7, 0.75, 0.7],
  muscles: [0, 1, 0.1, 0.05],
  skeleton: [0.22, 1, 0.85, 0.5],
  organs: [0.42, 0.26, 1, 0.16],
  vessels: [0.05, 0.1, 0.85, 0.12],
  nerves: [0.03, 0.12, 0.14, 1],
}

function sampleCurve(curve: number[], depth: number): number {
  const i = Math.min(Math.floor(depth), curve.length - 2)
  return MathUtils.lerp(curve[i], curve[i + 1], depth - i)
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Selected regions take the triage colour, so the 3D view and the panel agree. */
function useAccent(): string {
  return useStore((s) => LEVELS[s.analysis?.triage.level ?? 'routine'].color)
}

function useRegionPointer(id: string | undefined) {
  const hover = useStore((s) => s.hover)
  const select = useStore((s) => s.select)
  const profileOpen = useProfile((s) => s.view !== null)
  // Behind the profile the body only shows answers. A tap must not start a symptom check.
  if (!id || profileOpen) return {}
  // Tapping a leg, lung or kidney also answers which side it is.
  const sideOf = (e: ThreeEvent<MouseEvent>) => (e.point.x > 0 ? 'left' : 'right')
  return {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation()
      if (e.pointerType === 'mouse') hover(id, sideOf(e))
    },
    onPointerOut: () => {
      if (useStore.getState().hoveredId === id) hover(null)
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation()
      // Releasing an orbit drag over an organ is not a click.
      if (e.delta <= 6) select(id, sideOf(e))
    },
  }
}

function Organ({
  id,
  geometry,
  layer,
}: {
  id: string
  geometry: BufferGeometry
  layer: { current: Record<keyof typeof DEPTH_CURVES, number> }
}) {
  const known = useStore((s) => s.graph?.regions.some((r) => r.id === id) ?? false)
  const lit = useLit().some((place) => place.id === id)
  const accent = useAccent()
  const pointer = useRegionPointer(known ? id : undefined)
  const material = useMemo(createOrganMaterial, [])
  useEffect(() => () => material.dispose(), [material])
  const target = useMemo(() => new Color(), [])

  useFrame((_, dt) => {
    const { selectedId, hoveredId, entries, graph } = useStore.getState()
    const active = selectedId === id
    const hovered = hoveredId === id || lit
    target.set(active ? accent : hovered ? '#FFFFFF' : '#9AA3AD')
    const t = 1 - Math.exp(-dt * 9)
    const u = material.uniforms
    const side = active && graph?.regions.find((r) => r.id === id)?.paired ? entries[id]?.side : null
    u.uSide.value = side === 'left' ? 1 : side === 'right' ? -1 : 0
    u.uColor.value.lerp(target, t)
    u.uSolid.value = MathUtils.lerp(u.uSolid.value, active ? 1 : hovered ? 0.35 : 0, t)
    const opacity = active || hovered ? 1 : layer.current.organs * (selectedId ? 0.3 : 0.7)
    u.uOpacity.value = MathUtils.lerp(u.uOpacity.value, opacity, t)
    // A faint organ must not punch a hole in the bones and nerves behind it.
    material.depthWrite = u.uSolid.value > 0.6
  })

  return <mesh geometry={geometry} material={material} renderOrder={1} {...pointer} />
}

function RegionMarker({ face: { region, side } }: { face: Face }) {
  const pointer = useRegionPointer(region.id)
  const group = useRef<Group>(null)
  const ring = useRef<Mesh>(null)
  const chosen = useEntry().side
  const active = useStore((s) => s.selectedId === region.id) && (!side || !chosen || chosen === 'both' || chosen === side)
  const hovered = useStore((s) => s.hoveredId === region.id && (!side || !s.hoveredSide || s.hoveredSide === side))
  // Hovering the list lights up both sides, but one label is enough.
  const labelled = useStore((s) => side !== 'right' || s.hoveredSide === 'right')
  const quiet = useStore((s) => s.selectedId !== null)
  const accent = useAccent()
  const color = active ? accent : '#F4F1EA'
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
      {hovered && labelled && !active && (
        <Html zIndexRange={[15, 0]} style={{ pointerEvents: 'none' }}>
          <div className="canvas-label">
            <strong>{region.name}</strong>
            <span>{region.subtitle}</span>
          </div>
        </Html>
      )}
    </group>
  )
}

function ReferralPath({ path, color, delay }: { path: Pathway; color: string; delay: number }) {
  const end = useRef<Group>(null)
  const pulse = useRef<Mesh>(null)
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

  useFrame(({ camera, clock }) => {
    start.current ??= clock.elapsedTime
    const t = still ? 1 : MathUtils.clamp((clock.elapsedTime - start.current - delay) / 0.95, 0, 1)
    const progress = 1 - (1 - t) ** 3
    for (const m of materials) {
      m.uniforms.uProgress.value = progress
      if (!still) m.uniforms.uTime.value = clock.elapsedTime * 0.85
    }
    if (progress > 0.97 && !arrived) setArrived(true)
    end.current?.quaternion.copy(camera.quaternion)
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
        </group>
      )}
    </group>
  )
}

function Anatomy({ parts }: { parts: AnatomyParts }) {
  const regions = useStore((s) => s.graph?.regions)
  const profileOpen = useProfile((s) => s.view !== null)
  const faces = useFaces()
  const accent = useAccent()

  const clouds = useMemo(() => {
    // Phones draw fewer dots: the body is smaller there, and so is the GPU.
    const share = window.innerWidth < DESKTOP ? 0.55 : 1
    const looks: Record<DotLayer, [curve: keyof typeof DEPTH_CURVES, size: number, base: number, edge: number]> = {
      skin: ['skin', 0.0013, 0.12, 0.8],
      skeleton: ['skeleton', 0.0013, 0.46, 0.5],
      muscles: ['muscles', 0.0012, 0.22, 0.55],
      vessels: ['vessels', 0.0011, 0.4, 0.4],
      brain: ['nerves', 0.0012, 0.35, 0.5],
      nerves: ['nerves', 0.0012, 0.5, 0.45],
      heart: ['organs', 0.0011, 0.2, 0.55],
      lungs: ['organs', 0.0011, 0.2, 0.55],
      liver: ['organs', 0.0011, 0.2, 0.55],
      stomach: ['organs', 0.0011, 0.2, 0.55],
      kidneys: ['organs', 0.0011, 0.2, 0.55],
    }
    return (Object.keys(looks) as DotLayer[]).map((name) => {
      const [layer, size, base, edge] = looks[name]
      const geometry = parts.dots[name]
      // The dots are stored in random order, so a prefix is still an even scan.
      geometry.setDrawRange(0, Math.round(geometry.getAttribute('position').count * share))
      return { layer, geometry, material: createPointMaterial({ color: '#E9EDF2', size, base, edge }) }
    })
  }, [parts])
  useEffect(
    () => () => {
      for (const c of clouds) c.material.dispose()
    },
    [clouds],
  )

  const depth = useRef(useStore.getState().depth)
  const layer = useRef(
    Object.fromEntries(Object.keys(DEPTH_CURVES).map((k) => [k, 0])) as Record<
      keyof typeof DEPTH_CURVES,
      number
    >,
  )
  const still = useMemo(reducedMotion, [])
  const gather = useRef(still ? 1 : 0)
  const focus = useRef({ amount: 0, point: new Vector3() })

  useFrame(({ size, viewport }, dt) => {
    const goal = useStore.getState().depth
    depth.current = still ? goal : MathUtils.damp(depth.current, goal, 5.5, dt)
    for (const key of Object.keys(DEPTH_CURVES) as (keyof typeof DEPTH_CURVES)[])
      layer.current[key] = sampleCurve(DEPTH_CURVES[key], depth.current)

    // Cap the step: the first frame after loading can be very long.
    gather.current = Math.min(1, gather.current + Math.min(dt, 0.05) / 1.9)

    focus.current.amount = MathUtils.damp(focus.current.amount, faces.length ? 1 : 0, 6, dt)
    if (faces.length === 1) focus.current.point.set(...faces[0].region.anchor)
    else if (faces.length) focus.current.point.set(0, faces[0].region.anchor[1], 0)
    const scale = (size.height * viewport.dpr) / (2 * Math.tan(MathUtils.degToRad(FOV / 2)))
    for (const cloud of clouds) {
      const u = cloud.material.uniforms
      u.uOpacity.value = layer.current[cloud.layer]
      u.uGather.value = gather.current
      u.uScale.value = scale
      u.uPixelRatio.value = viewport.dpr
      u.uFocusAmount.value = focus.current.amount
      u.uFocus.value.copy(focus.current.point)
    }
  })

  return (
    <group>
      {Object.entries(parts.organs).map(([id, geometry]) => (
        <Organ key={id} id={id} geometry={geometry} layer={layer} />
      ))}
      {clouds.map((c, i) => (
        <points
          key={i}
          geometry={c.geometry}
          material={c.material}
          renderOrder={3}
          frustumCulled={false}
          raycast={() => null}
        />
      ))}

      {!profileOpen &&
        regions?.flatMap((region) =>
        facesOf(region, null).map((face) => <RegionMarker key={`${region.id}/${face.side}`} face={face} />),
      )}
      {faces.flatMap(({ side, region }) =>
        region.pathways.map((path, i) => (
          <ReferralPath
            key={`${region.id}/${side}/${path.id}`}
            path={path}
            color={accent}
            delay={0.25 + i * 0.16}
          />
        )),
      )}
    </group>
  )
}

function Body() {
  const parts = useAnatomy()
  const setBodyStatus = useStore((s) => s.setBodyStatus)
  useEffect(() => setBodyStatus('ready'), [setBodyStatus])
  return <Anatomy parts={parts} />
}

/** Without the anatomy files the region list and the red-flag check still work. */
class BodyBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.error('Could not load the anatomy files.', error)
    useStore.getState().setBodyStatus('error')
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

const PRESETS: Record<Preset, { min: Vec3; max: Vec3; from: Vec3 }> = {
  anterior: { min: [-0.36, 0, 0], max: [0.36, 1.76, 0], from: [0, 0.03, 1] },
  posterior: { min: [-0.36, 0, 0], max: [0.36, 1.76, 0], from: [0, 0.03, -1] },
  thorax: { min: [-0.24, 1.06, 0], max: [0.24, 1.58, 0], from: [0.12, 0.06, 1] },
}
/** Head to waist, for the strip above a profile screen on a phone. */
const UPPER_BODY = { min: [-0.24, 1.04, 0], max: [0.24, 1.78, 0], from: [0, 0.03, 1] } satisfies (typeof PRESETS)[Preset]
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
  const side = useStore((s) => (s.selectedId ? s.entries[s.selectedId]?.side : null) ?? null)
  const bannerBottom = useStore((s) => s.bannerBottom)
  const setCapture = useStore((s) => s.setCapture)
  const profileOpen = useProfileLayout()
  const first = useRef(true)

  useEffect(() => {
    const rig = controls.current
    if (!rig) return
    const box = new Box3()
    let from: Vec3
    if (view.kind === 'preset') {
      // A phone has only a strip for the body there, so show the organs, not the feet.
      const p = profileOpen && size.width < DESKTOP ? UPPER_BODY : PRESETS[view.id]
      box.set(new Vector3(...p.min), new Vector3(...p.max))
      from = p.from
    } else {
      const region = regions?.find((r) => r.id === view.id)
      if (!region) return
      const faces = facesOf(region, side)
      for (const f of faces)
        for (const p of [f.region.anchor, ...f.region.pathways.flatMap((x) => x.points)])
          box.expandByPoint(new Vector3(...p))
      box.expandByScalar(0.09)
      const [x, y, z] = REGION_VIEWS[region.view]
      // Look from the side that was chosen, or straight on for both.
      from = !region.paired ? [x, y, z] : [faces.length > 1 ? 0 : faces[0].side === 'left' ? x : -x, y, z]
    }

    const inset = insetsFor(size.width, size.height, hasRegion, bannerBottom, profileOpen)
    const freeW = size.width - inset.left - inset.right
    const freeH = size.height - inset.top - inset.bottom
    const extent = box.getSize(new Vector3())
    const center = box.getCenter(new Vector3())
    // Metres per pixel needed to fit the box into the uncovered area.
    // With a region open, leave a column on each side for its labels.
    const roomW = Math.min(freeW * 0.86, view.kind === 'region' ? freeW - LABEL_ROOM * 2 : freeW)
    const tall = view.kind === 'region' ? Math.max(extent.y, MIN_REGION_HEIGHT) : extent.y
    const fit = Math.max(tall / (freeH * 0.94), Math.max(extent.x, 0.3) / roomW)
    const perMetre = size.height / (2 * Math.tan(MathUtils.degToRad(FOV / 2)))
    const distance = MathUtils.clamp(fit * perMetre, 0.8, MAX_DISTANCE)
    // The offset below must match the distance in use, not the one asked for.
    const scale = distance / perMetre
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
  }, [view, nonce, regions, side, hasRegion, bannerBottom, profileOpen, size.width, size.height])

  useEffect(() => {
    setCapture(() => {
      gl.render(scene, camera)
      const inset = insetsFor(size.width, size.height, true, bannerBottom)
      const ratio = gl.domElement.width / size.width
      const w = size.width - inset.left - inset.right
      const h = size.height - inset.top - inset.bottom
      const side = Math.min(w, h)
      const out = document.createElement('canvas')
      out.width = out.height = 720
      const ctx = out.getContext('2d')
      if (!ctx) return null
      ctx.fillStyle = '#060708'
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
  }, [gl, scene, camera, size.width, size.height, bannerBottom, setCapture])

  return (
    <CameraControls
      ref={controls}
      camera={camera as PerspectiveCamera}
      minDistance={0.5}
      maxDistance={MAX_DISTANCE}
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
  const accent = useAccent()
  const leaders = useRef<HTMLDivElement>(null)
  const status = useStore((s) => s.bodyStatus)
  return (
    <div
      className="absolute inset-0"
      style={{ cursor: hovered ? 'pointer' : 'grab' }}
      role="img"
      aria-label="3D body. Every region can also be opened from the region list."
    >
      <Canvas flat dpr={[1, 2]} camera={{ fov: FOV, near: 0.05, far: 30, position: [0, 0.9, 4] }}>
        <color attach="background" args={['#060708']} />
        <BodyBoundary>
          <Suspense fallback={null}>
            <Body />
          </Suspense>
        </BodyBoundary>
        <CameraRig />
        <LeaderDriver layer={leaders} />
      </Canvas>
      {status === 'ready' ? (
        <Leaders layer={leaders} color={accent} />
      ) : (
        <p className="body-status" role="status">
          {status === 'loading'
            ? 'Loading the 3D body…'
            : 'The 3D body could not load. You can still use the list and the red-flag check. Reload the page to try again.'}
        </p>
      )}
    </div>
  )
}
