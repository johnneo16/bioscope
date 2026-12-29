import { Phone, TriangleAlert } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useStore, useUnplacedSigns } from '../store'

export function AlertBanner() {
  const analysis = useStore((s) => s.analysis)
  const numbers = useStore((s) => s.graph?.emergency_numbers)
  const setBottom = useStore((s) => s.setBannerBottom)
  const box = useRef<HTMLDivElement>(null)
  const signs = useUnplacedSigns()
  const emergency = analysis?.triage.level === 'emergency'
  const shown = emergency || signs.length > 0

  // The camera frames the body below the banner, so report where it ends.
  useEffect(() => {
    const el = box.current
    if (!shown || !el) return
    const report = () => setBottom(Math.round(el.getBoundingClientRect().bottom))
    const observer = new ResizeObserver(report)
    observer.observe(el)
    window.addEventListener('resize', report)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', report)
      setBottom(0)
    }
  }, [shown, setBottom])

  if (!shown) return null

  // On phones the region sheet carries the full wording, so the body stays visible.
  return (
    <div
      ref={box}
      role="alert"
      className="pointer-events-auto rounded-md border border-alert bg-[#2a0a0d] p-2.5 text-white lg:absolute lg:top-4 lg:left-[240px] lg:right-[400px] lg:mx-auto lg:max-w-xl lg:p-3"
    >
      <div className="flex gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-[#fca5a5]" aria-hidden />
        <div className="min-w-0">
          <p className="font-semibold">{emergency ? analysis.triage.headline : 'Get emergency help now'}</p>
          <p className="mt-0.5 hidden text-[13px] lg:block leading-snug text-[#fecaca]">{emergency ? analysis.triage.action : signs[0].guidance}</p>
          <div className="mt-2 -ml-8 flex flex-wrap gap-1 lg:ml-0 lg:gap-2">
            {numbers?.map((n) => (
              <a
                key={n.number}
                href={`tel:${n.number}`}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-white px-1.5 lg:px-3 text-[13px] font-semibold text-[#7f1d1d] hover:bg-[#fee2e2]"
              >
                <Phone className="size-3.5 max-[389px]:hidden" aria-hidden />
                <span className="tabular-nums">{n.number}</span>
                <span className="font-normal">{n.region}</span>
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
