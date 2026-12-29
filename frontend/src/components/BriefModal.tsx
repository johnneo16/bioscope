import { Check, Copy, Printer, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { briefToText, buildBrief, profilePart } from '../lib/brief'
import { LEVELS } from '../lib/labels'
import { EMPTY_REVIEW } from '../lib/review'
import { placeName } from '../lib/sides'
import type { Analysis, Region } from '../lib/types'
import { forBrief, useProfile, useRelated, useTrackingChoices } from '../profile'
import { useEntry, useSelectedRegion, useStore } from '../store'

async function copyText(text: string, host: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Clipboard API needs HTTPS or localhost; this covers a LAN address.
    // The field must sit inside the open dialog, or it cannot take focus.
    const field = document.createElement('textarea')
    field.value = text
    host.append(field)
    field.select()
    const ok = document.execCommand('copy')
    field.remove()
    return ok
  }
}

function BriefContent({ region, analysis }: { region: Region; analysis: Analysis }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const close = useStore((s) => s.setBriefOpen)
  const names = useStore((s) => s.graph?.associated_symptoms) ?? {}
  const entry = useEntry()
  const review = useStore((s) => s.reviews[region.id]) ?? EMPTY_REVIEW
  const [image, setImage] = useState<string | null>(null)
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle')
  const [brief] = useState(() => buildBrief(region, entry, analysis, names, review))

  // Read live, so that locking the profile also takes it off this page.
  const person = useProfile((s) => s.profile)
  const inBrief = useProfile((s) => s.inBrief)
  const { topics } = useRelated(region)
  const profile = profilePart(forBrief(person), useTrackingChoices(region.id), inBrief, topics ?? [])

  useEffect(() => {
    const el = dialog.current
    if (el && !el.open) el.showModal()
    setImage(useStore.getState().capture?.() ?? null)
  }, [])

  const level = LEVELS[analysis.triage.level]
  const levelVar = { routine: 'signal', soon: 'signal', urgent: 'caution', emergency: 'alert' }[analysis.triage.level]

  return (
    <dialog
      ref={dialog}
      className="brief"
      aria-labelledby="brief-title"
      onClose={() => close(false)}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
    >
      <div className="p-5 sm:p-7">
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 id="brief-title" className="text-[20px] font-semibold">
              Pre-Visit Telemetry Brief
            </h2>
            <p className="mt-0.5 text-[13px] text-soft tabular-nums">{brief.created}</p>
          </div>
          <button
            type="button"
            aria-label="Close brief"
            onClick={() => dialog.current?.close()}
            className="no-print -mt-1 -mr-2 grid size-10 place-items-center rounded-md text-soft hover:text-ink"
          >
            <X className="size-5" />
          </button>
        </header>

        <section
          className="mt-5 rounded-md border p-4"
          style={{
            borderColor: `var(--color-${levelVar})`,
            background: `color-mix(in srgb, var(--color-${levelVar}) 10%, transparent)`,
          }}
        >
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-semibold">{analysis.triage.headline}</h3>
            <span className="shrink-0 text-[13px] font-medium">{level.label}</span>
          </div>
          <p className="mt-1 text-[14px] leading-snug">{analysis.triage.action}</p>
        </section>

        <section className="mt-5 grid gap-5 sm:grid-cols-[1fr_220px]">
          <dl className="grid content-start text-[14px] leading-snug">
            {brief.facts.map((f) => (
              <div key={f.label} className="grid grid-cols-[112px_1fr] gap-3 border-b border-hairline py-2 first:pt-0">
                <dt className="text-soft">{f.label}</dt>
                <dd className="tabular-nums">{f.value}</dd>
              </div>
            ))}
          </dl>
          {image && (
            <figure className="max-sm:order-first">
              <img
                src={image}
                alt={`3D view of ${placeName(region, entry.side)} with its referral pathways`}
                className="aspect-square w-full rounded-md border border-hairline object-cover max-sm:max-h-56"
              />
              <figcaption className="mt-1.5 text-[12px] leading-snug text-soft">
                Can be felt in: {region.referred_zones.join(', ')}
              </figcaption>
            </figure>
          )}
        </section>

        {profile.facts.length > 0 && (
          <section className="mt-6">
            <h3 className="text-[15px] font-semibold">From my health profile</h3>
            <p className="mt-1 text-[13px] text-soft">My own answers, not checked by a doctor.</p>
            <dl className="mt-2 text-[14px] leading-snug">
              {profile.facts.map((f) => (
                <div
                  key={f.label}
                  className={`grid border-b border-hairline py-2 ${f.long ? 'gap-1 sm:grid-cols-[112px_1fr] sm:gap-3' : 'grid-cols-[112px_1fr] gap-3'}`}
                >
                  <dt className="text-soft">{f.label}</dt>
                  <dd className="break-words whitespace-pre-line tabular-nums">{f.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <section className="mt-6">
          <h3 className="text-[15px] font-semibold">Red-flag check</h3>
          <p className="mt-1 text-[14px]">{brief.flagStatus}</p>
          {brief.gaps.map((gap) => (
            <p key={gap} className="mt-1 text-[14px] break-words">
              {gap}
            </p>
          ))}
          <ul className="mt-2 space-y-2">
            {analysis.red_flags.map((f) => (
              <li key={f.id} className="text-[14px] leading-snug">
                <span className="font-medium">{f.title}.</span> <span className="text-soft">{f.guidance}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-6">
          <h3 className="text-[15px] font-semibold">Questions for the doctor</h3>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[14px] leading-snug tabular-nums">
            {[...analysis.questions, ...profile.questions].map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
        </section>

        <div className="no-print mt-7 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              const ok = await copyText(briefToText(brief, analysis, profile), dialog.current!)
              setCopied(ok ? 'done' : 'failed')
            }}
            className="inline-flex min-h-10 items-center gap-2 rounded-md bg-signal px-4 text-[13px] font-semibold text-[#15120c] hover:bg-[#ffffff]"
          >
            {copied === 'done' ? <Check className="size-4" /> : <Copy className="size-4" />}
            <span aria-live="polite">
              {copied === 'done' ? 'Copied' : copied === 'failed' ? 'Copy blocked, use Print' : 'Copy text'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-10 items-center gap-2 rounded-md border border-hairline px-4 text-[13px] font-medium hover:border-signal"
          >
            <Printer className="size-4" /> Print or save as PDF
          </button>
        </div>

        <footer className="mt-5 border-t border-hairline pt-3 text-[12px] text-soft">{analysis.disclaimer}</footer>
      </div>
    </dialog>
  )
}

export function BriefModal() {
  const region = useSelectedRegion()
  const analysis = useStore((s) => s.analysis)
  if (!region || !analysis) return null
  return createPortal(<BriefContent region={region} analysis={analysis} />, document.body)
}
