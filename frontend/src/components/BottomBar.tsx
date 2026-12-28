import { ClipboardList } from 'lucide-react'
import { useSelectedRegion, useStore } from '../store'

export function BottomBar() {
  const region = useSelectedRegion()
  const status = useStore((s) => s.analysisStatus)
  const setBriefOpen = useStore((s) => s.setBriefOpen)
  const ready = region !== null && status === 'ready'

  const hint = !region
    ? 'Select a body region to start.'
    : status === 'error'
      ? 'Reconnect to the API to create the brief.'
      : region.name

  return (
    <div className="glass pointer-events-auto flex items-center justify-between gap-3 p-2 pl-4 lg:absolute lg:bottom-4 lg:left-[272px] lg:right-[416px] lg:mx-auto lg:w-fit">
      <p className="text-[13px] leading-tight text-soft">{hint}</p>
      <button
        type="button"
        disabled={!ready}
        onClick={() => setBriefOpen(true)}
        className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-[10px] bg-signal px-4 text-[13px] font-semibold text-[#04121b] transition-colors hover:bg-[#7dd3fc] disabled:bg-hairline disabled:text-soft"
      >
        <ClipboardList className="size-4" aria-hidden />
        Create pre-visit brief
      </button>
    </div>
  )
}
