import { Phone, TriangleAlert } from 'lucide-react'
import { useStore } from '../store'

export function AlertBanner() {
  const analysis = useStore((s) => s.analysis)
  const numbers = useStore((s) => s.graph?.emergency_numbers)
  if (analysis?.triage.level !== 'emergency') return null

  // On phones the region sheet carries the full wording, so the body stays visible.
  return (
    <div
      role="alert"
      className="pointer-events-auto rounded-xl border border-alert bg-[#2a0a0d] p-2.5 text-white lg:absolute lg:top-4 lg:left-[272px] lg:right-[416px] lg:mx-auto lg:max-w-xl lg:p-4"
    >
      <div className="flex gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-[#fca5a5]" aria-hidden />
        <div className="min-w-0">
          <p className="font-semibold">{analysis.triage.headline}</p>
          <p className="mt-0.5 hidden text-[13px] lg:block leading-snug text-[#fecaca]">{analysis.triage.action}</p>
          <div className="mt-2 flex flex-wrap gap-1.5 lg:gap-2">
            {numbers?.map((n) => (
              <a
                key={n.number}
                href={`tel:${n.number}`}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-white px-2 lg:px-3 text-[13px] font-semibold text-[#7f1d1d] hover:bg-[#fee2e2]"
              >
                <Phone className="size-3.5" aria-hidden />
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
