import { ClipboardList } from 'lucide-react'
import { placeName } from '../lib/sides'
import { useEntry, useHold, useSelectedRegion, useStore } from '../store'

export function BottomBar() {
  const region = useSelectedRegion()
  const { side } = useEntry()
  const status = useStore((s) => s.analysisStatus)
  const setBriefOpen = useStore((s) => s.setBriefOpen)
  const reading = useStore((s) => s.reading)
  const hold = useHold()
  const ready = region !== null && status === 'ready' && !reading && !hold

  const hint = !region
    ? 'Select a body region to start.'
    : status === 'error'
      ? 'Reconnect to the API to create the brief.'
      : hold === 'side'
        ? 'Choose a side to create the brief.'
      : hold === 'question'
        ? 'Answer the question to create the brief.'
        : hold
          ? 'Pick your symptoms to create the brief.'
          : placeName(region, side)

  return (
    <div className="glass pointer-events-auto flex items-center justify-between gap-3 p-2 pl-4 lg:absolute lg:bottom-4 lg:left-[240px] lg:right-[400px] lg:mx-auto lg:w-fit">
      <p className="text-[13px] leading-tight text-soft">{hint}</p>
      <button
        type="button"
        disabled={!ready}
        onClick={() => setBriefOpen(true)}
        className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-md bg-signal px-4 text-[13px] font-semibold text-[#15120c] transition-colors hover:bg-[#ffffff] disabled:bg-hairline disabled:text-soft"
      >
        <ClipboardList className="size-4" aria-hidden />
        Create pre-visit brief
      </button>
    </div>
  )
}
