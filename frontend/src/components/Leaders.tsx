import { useFrame } from '@react-three/fiber'
import { type RefObject, useMemo, useRef } from 'react'
import { Vector3 } from 'three'
import { DESKTOP, insetsFor } from '../lib/layout'
import { facesOf, placeName } from '../lib/sides'
import type { Region } from '../lib/types'
import { useLit, useProfileLayout } from '../profile'
import { useEntry, useFaces, useStore } from '../store'

const GAP = 22
const MARGIN = 16
const SIDE_MARGIN = 5

/** With both sides drawn, only one copy is labelled. The first point is the organ, the rest are the places its pain can be felt. */
const pointsOf = (region: Region) => [region.anchor, ...region.pathways.map((p) => p.points.at(-1)!)]

/** Below this height a place is outside the strip that a phone shows. */
const STRIP_FLOOR = 1.04

/** Places that answers or saved checks in the health profile belong to. */
function useLitRegions() {
  const lit = useLit()
  const regions = useStore((s) => s.graph?.regions)
  return useMemo(
    () =>
      lit.flatMap(({ id, label, checks, side = null }) => {
        const region = regions?.find((r) => r.id === id)
        if (!region) return []
        const drawn = facesOf(region, side)[0].region
        if (window.innerWidth < DESKTOP && drawn.anchor[1] < STRIP_FLOOR) return []
        const text = label ?? `${placeName(region, side)}, ${checks}\u00a0${checks === 1 ? 'check' : 'checks'}`
        return [{ region: drawn, label: text }]
      }),
    [lit, regions],
  )
}

/** Side labels, joined to the body by dotted lines that `LeaderDriver` places on every frame. */
export function Leaders({ layer, color }: { layer: RefObject<HTMLDivElement | null>; color: string }) {
  const region = useFaces()[0]?.region
  const { side } = useEntry()
  const lit = useLitRegions()
  if (lit.length)
    return (
      <div key="profile" ref={layer} className="leaders text-signal">
        <svg aria-hidden>
          {lit.map(({ region: r }) => (
            <polyline key={r.id} />
          ))}
        </svg>
        {lit.map(({ region: r, label }) => (
          <div key={r.id} className="leader font-medium">
            {label}
          </div>
        ))}
      </div>
    )
  if (!region) return null
  const count = region.pathways.length
  return (
    <div key={`${region.id}/${side}`} ref={layer} className="leaders" style={{ color }} aria-hidden>
      <svg>
        {pointsOf(region).map((_, i) => (
          <polyline key={i} style={{ animationDelay: `${i ? 1 + i * 0.16 : 0.2}s` }} />
        ))}
      </svg>
      <div className="leader leader--organ" style={{ animationDelay: '0.2s' }}>
        <strong>{placeName(region, side)}</strong>
        <span className="leader-count">{count}</span>
        <span className="leader-note">{count === 1 ? 'place' : 'places'} this pain can be felt</span>
      </div>
      {region.pathways.map((p, i) => (
        <div key={p.id} className="leader" style={{ animationDelay: `${1.16 + i * 0.16}s` }}>
          {p.zone}
        </div>
      ))}
    </div>
  )
}

const v = new Vector3()

export function LeaderDriver({ layer }: { layer: RefObject<HTMLDivElement | null> }) {
  const region = useFaces()[0]?.region
  const lit = useLitRegions()
  const profileOpen = useProfileLayout()
  const sides = useRef<{ of: unknown; left: boolean[] }>({ of: null, left: [] })
  const points = useMemo(
    () => (lit.length ? lit.map((l) => l.region.anchor) : region ? pointsOf(region) : []),
    [lit, region],
  )

  // Runs after the camera controls, so the lines never trail the body.
  useFrame(({ camera, size }) => {
    const root = layer.current
    if (!points.length || !root) return
    const labels = root.querySelectorAll<HTMLElement>('.leader')
    const lines = root.querySelectorAll('polyline')
    if (labels.length !== points.length) return

    const inset = insetsFor(size.width, size.height, true, useStore.getState().bannerBottom, profileOpen)
    const x0 = inset.left || MARGIN
    const x1 = size.width - inset.right - MARGIN
    const middle = (x0 + x1) / 2
    if (sides.current.of !== points) sides.current = { of: points, left: [] }
    const { left } = sides.current

    const items = points.map((p, i) => {
      v.set(...p).project(camera)
      const x = ((v.x + 1) / 2) * size.width
      const y = ((1 - v.y) / 2) * size.height
      // A small margin stops flicker. Keep it small: a left and a right point can sit
      // close to the middle, and a label stuck on the wrong side reads as the wrong side.
      if (i === 0 && !lit.length) left[i] = true
      else if (left[i] === undefined) left[i] = x < middle
      else if (Math.abs(x - middle) > SIDE_MARGIN) left[i] = x < middle
      return { i, x, y, h: labels[i].offsetHeight, w: labels[i].offsetWidth, top: 0 }
    })

    for (const side of [true, false]) {
      const column = items.filter((it) => left[it.i] === side).sort((a, b) => a.y - b.y)
      const width = Math.max(0, ...column.map((it) => it.w))
      let floor = inset.top
      for (const it of column) {
        it.top = Math.max(it.y - it.h / 2, floor)
        floor = it.top + it.h + GAP
      }
      let ceiling = size.height - inset.bottom
      for (const it of column.reverse()) {
        it.top = Math.min(it.top, ceiling - it.h)
        ceiling = it.top - GAP
      }
      for (const it of column) {
        // Labels share one inner edge, so the lines start in a neat column.
        const lx = side ? x0 + width - it.w : x1 - width
        labels[it.i].style.transform = `translate(${lx.toFixed(1)}px, ${it.top.toFixed(1)}px)`
        labels[it.i].dataset.side = side ? 'left' : 'right'
        const from = side ? lx + it.w + 6 : lx - 6
        const ly = it.top + it.h / 2
        const run = Math.max(0, Math.abs(it.x - from) - Math.abs(it.y - ly))
        const elbow = side ? Math.min(from + run, it.x) : Math.max(from - run, it.x)
        // Skip the line when the point sits behind its own label.
        const clear = side ? it.x > from : it.x < from
        lines[it.i].setAttribute('points', clear ? `${from},${ly} ${elbow},${ly} ${it.x},${it.y}` : '')
      }
    }
  })
  return null
}
