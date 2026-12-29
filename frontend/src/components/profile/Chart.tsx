import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { clock, monthsAgo, readingValue, shortDay, timeOf } from '../../lib/tracking'
import type { Measurement, Reading } from '../../lib/types'

const AXIS = 34
const FOOT = 24
const TOP = 8

export function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const watch = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return [ref, width] as const
}

/** Round steps around the readings. The least span keeps small changes looking small. */
function scale(values: number[], span: number) {
  let lo = Math.min(...values)
  let hi = Math.max(...values)
  const missing = Math.max(0, span - (hi - lo)) / 2
  lo = Math.max(0, lo - missing)
  hi += missing
  const raw = (hi - lo) / 5
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].find((n) => n * unit >= raw * 0.999)! * unit
  const from = Math.floor(lo / step)
  const to = Math.ceil(hi / step)
  return Array.from({ length: to - from + 1 }, (_, i) => Number(((from + i) * step).toFixed(2)))
}

function months(from: Date, to: Date, most: number) {
  const all: Date[] = []
  for (let d = new Date(from.getFullYear(), from.getMonth() + 1, 1); d <= to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1))
    all.push(d)
  const every = [1, 2, 3, 6, 12, 24, 60, 120].find((n) => all.length / n <= most) ?? 240
  return all.filter((d) => (d.getFullYear() * 12 + d.getMonth()) % every === 0)
}

/** Readings over time, as they were typed. No zones and no colors that call one good or bad. */
export function Chart({
  kind,
  readings,
  range,
  oldest,
  onAll,
}: {
  kind: Measurement
  readings: Reading[]
  /** Months to show, or null for everything. */
  range: number | null
  /** The first reading of any kind, so that all charts share one time axis. */
  oldest: string
  onAll: () => void
}) {
  const [box, width] = useWidth()
  const [picked, setPicked] = useState<string | null>(null)
  const now = new Date()
  const start = range === null ? new Date(Math.min(timeOf(oldest), monthsAgo(3, now).getTime())) : monthsAgo(range, now)
  const shown = readings.filter((r) => timeOf(r.at) >= start.getTime())
  const chosen = shown.findIndex((r) => r.id === picked)
  const head = shown[chosen] ?? readings.at(-1)!

  const height = kind.lower ? 200 : 132
  const plot = Math.max(1, width - AXIS)
  const ticks = scale(
    (shown.length ? shown : [head]).flatMap((r) => (r.lower === null ? [r.value] : [r.value, r.lower])),
    kind.span,
  )
  const lo = ticks[0]
  const hi = ticks.at(-1)!
  const x = (t: number) => 6 + ((t - start.getTime()) / (now.getTime() - start.getTime())) * (plot - 12)
  const y = (v: number) => TOP + ((hi - v) / (hi - lo)) * (height - TOP - FOOT)
  const bar = Math.max(2, Math.min(8, plot / Math.max(1, shown.length) - 2))
  const dots = plot / Math.max(1, shown.length) > 9

  const nearest = (clientX: number, el: Element) => {
    const at = clientX - el.getBoundingClientRect().left
    let best: Reading | null = null
    for (const r of shown)
      if (!best || Math.abs(x(timeOf(r.at)) - at) < Math.abs(x(timeOf(best.at)) - at)) best = r
    setPicked(best?.id ?? null)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!step || !shown.length) return
    e.preventDefault()
    const from = chosen < 0 ? shown.length - 1 : chosen + step
    setPicked(shown[Math.max(0, Math.min(shown.length - 1, from))].id)
  }

  return (
    <section className="mt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold">{kind.label}</h2>
        <button type="button" className="text-action" aria-label={`All readings, ${kind.label}, ${kind.unit}`} onClick={onAll}>
          All readings
        </button>
      </div>
      <p className="-mt-1.5 tabular-nums" aria-live={picked ? 'polite' : undefined}>
        <span className="text-[22px] font-semibold">{readingValue(head)}</span>{' '}
        <span className="text-[13px] text-soft">
          {kind.unit}, {shortDay(head.at)}, {clock(head.at)}
        </span>
      </p>
      <div ref={box} className="mt-2">
        {width > 0 && shown.length > 0 && (
          <div
            role="group"
            tabIndex={0}
            aria-label={`Chart of ${kind.label}, ${shown.length} ${shown.length === 1 ? 'reading' : 'readings'}. Left and right arrow keys move between them.`}
            className="cursor-crosshair touch-pan-y rounded-sm"
            onPointerMove={(e) => nearest(e.clientX, e.currentTarget)}
            onPointerDown={(e) => nearest(e.clientX, e.currentTarget)}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setPicked(null)}
            onKeyDown={onKeyDown}
            onBlur={() => setPicked(null)}
          >
            <svg width={width} height={height} className="chart" aria-hidden>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={0} x2={plot} y1={y(t)} y2={y(t)} />
                  <text x={width} y={y(t) + 4} textAnchor="end">
                    {t}
                  </text>
                </g>
              ))}
              {months(start, now, 5).map((d) => {
                const at = x(d.getTime())
                return at > plot - 24 ? null : (
                  <text key={d.getTime()} x={at} y={height - 4}>
                    {range === 3
                      ? d.toLocaleDateString(undefined, { month: 'short' })
                      : d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' })}
                  </text>
                )
              })}
              {chosen >= 0 && (
                <line className="chart-cursor" x1={x(timeOf(head.at))} x2={x(timeOf(head.at))} y1={0} y2={height - FOOT} />
              )}
              {!kind.lower && (
                <polyline points={shown.map((r) => `${x(timeOf(r.at)).toFixed(1)},${y(r.value).toFixed(1)}`).join(' ')} />
              )}
              {shown.map((r) => {
                const at = x(timeOf(r.at))
                const on = r === shown[chosen]
                return r.lower !== null ? (
                  <rect
                    key={r.id}
                    x={at - bar / 2}
                    y={y(r.value)}
                    width={bar}
                    height={Math.max(2, y(r.lower) - y(r.value))}
                    rx={bar / 2}
                    opacity={chosen < 0 || on ? 1 : 0.5}
                  />
                ) : dots || on ? (
                  <circle key={r.id} cx={at} cy={y(r.value)} r={on ? 6 : 4} />
                ) : null
              })}
            </svg>
          </div>
        )}
        {!shown.length && <p className="text-[13px] text-soft">No readings in this time.</p>}
      </div>
    </section>
  )
}
