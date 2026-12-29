import { ChevronDown, ChevronUp, ExternalLink, RefreshCw, TriangleAlert, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { DURATIONS, FITS, LEVELS, ONSETS, SENSATIONS } from '../lib/labels'
import type { Analysis, Region } from '../lib/types'
import type { Hold } from '../lib/review'
import { placeCoordinates, placeName, SIDES } from '../lib/sides'
import { useRelated } from '../profile'
import { toggle, useEntry, useHold, useSelectedRegion, useStore } from '../store'
import { FromProfile, ProfileNotes } from './profile/FromProfile'
import { SaveCheck } from './profile/SaveCheck'
import { SymptomInput } from './SymptomInput'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-hairline px-4 py-4">
      <h3 className="mb-2.5 text-[13px] font-medium">{title}</h3>
      {children}
    </section>
  )
}

function ErrorNotice({ children, onRetry }: { children: ReactNode; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-md border border-caution/60 bg-caution/10 p-3 text-[13px] leading-snug">
      <p>{children}</p>
      <button type="button" onClick={onRetry} className="chip mt-2.5 inline-flex items-center gap-2">
        <RefreshCw className="size-3.5" aria-hidden /> Try again
      </button>
    </div>
  )
}

/** Places by body area, one area open at a time. */
function RegionList() {
  const regions = useStore((s) => s.graph?.regions)
  const areas = useStore((s) => s.graph?.areas)
  const select = useStore((s) => s.select)
  const hover = useStore((s) => s.hover)
  const [open, setOpen] = useState<string | null>(null)
  return (
    <div className="border-t border-hairline px-4">
      {areas?.map((area) => {
        const places = regions?.filter((r) => r.area === area.id) ?? []
        const shown = open === area.id
        return (
          <section key={area.id} className="border-b border-hairline last:border-b-0">
            <h3>
              <button
                type="button"
                aria-expanded={shown}
                aria-controls={`area-${area.id}`}
                onClick={() => setOpen(shown ? null : area.id)}
                className={`flex min-h-11 w-full items-center justify-between gap-3 text-left text-[14px] ${shown ? 'font-semibold' : ''}`}
              >
                {area.name}
                <span className="flex items-center gap-1.5 text-[12px] font-normal text-soft tabular-nums">
                  {places.length}
                  <ChevronDown className={`size-3.5 ${shown ? 'rotate-180' : ''}`} aria-hidden />
                </span>
              </button>
            </h3>
            <ul id={`area-${area.id}`} hidden={!shown} className="pb-2">
              {places.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => select(r.id)}
                    onPointerEnter={(e) => e.pointerType === 'mouse' && hover(r.id)}
                    onPointerLeave={() => hover(null)}
                    className="min-h-10 w-full rounded-md px-3 py-2 text-left text-[14px] hover:bg-signal/10"
                  >
                    {r.name}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function SideChoice() {
  const { side } = useEntry()
  const patch = useStore((s) => s.patchEntry)
  return (
    <div className="px-4 pb-4">
      {!side && (
        <p id="side-question" className="mb-2 text-[13px] font-medium">
          Which side?
        </p>
      )}
      <div className="segmented" role="group" aria-label="Side of your body">
        {SIDES.map((s) => (
          <button key={s.id} type="button" aria-pressed={side === s.id} onClick={() => patch({ side: s.id })}>
            {s.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The same signs in every place, because they are an emergency wherever they are. */
function EmergencySigns() {
  const signs = useStore((s) => s.graph?.anywhere) ?? []
  const entry = useEntry()
  const patch = useStore((s) => s.patchEntry)
  const chosen = signs.some((s) => entry.associated.includes(s.id))
  const [open, setOpen] = useState(false)
  const shown = open || chosen
  return (
    <section className="border-t border-hairline px-4 py-4">
      <h3>
        <button
          type="button"
          aria-expanded={shown}
          aria-controls="emergency-signs"
          disabled={chosen}
          onClick={() => setOpen(!open)}
          className="flex w-full items-center justify-between gap-3 rounded-md border border-[#8b8f96] p-3 text-left"
        >
          <span>
            <span className="block text-[14px] font-medium">Any of these emergency signs?</span>
            <span className="mt-0.5 block text-[13px] leading-snug text-soft">
              Face drooping, struggling to breathe, seizure, heavy bleeding and others
            </span>
          </span>
          {!chosen && <ChevronDown className={`size-4 shrink-0 text-soft ${shown ? 'rotate-180' : ''}`} aria-hidden />}
        </button>
      </h3>
      <div id="emergency-signs" hidden={!shown}>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {signs.map((s) => (
            <button
              key={s.id}
              type="button"
              className="chip"
              aria-pressed={entry.associated.includes(s.id)}
              onClick={() => {
                setOpen(true)
                patch({ associated: toggle(entry.associated, s.id) })
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}

const HOLDS: Record<Hold, { headline: string; text: string }> = {
  side: {
    headline: 'Choose a side first',
    text: 'The result can be more urgent when both sides are affected.',
  },
  question: {
    headline: 'Answer one question first',
    text: 'Your text may mention something that changes this result. See “Did you mean” below.',
  },
  empty: {
    headline: 'Pick your symptoms first',
    text: 'No symptoms were recognized in your text, so it has not been checked. Choose them below.',
  },
  unread: {
    headline: 'Your last text was not read',
    text: 'Try again, or choose your symptoms below. If you feel seriously unwell, call emergency services now.',
  },
}

/** Takes the place of a calm result that does not cover what the person wrote. */
function NotFinished({ hold }: { hold: Hold }) {
  return (
    <div
      className="mx-4 mb-4 rounded-md border border-caution bg-caution/10 p-3"
      aria-live="polite"
      data-testid="not-finished"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[14px] font-semibold">{HOLDS[hold].headline}</p>
        <p className="shrink-0 text-[12px] font-medium text-caution">Not finished</p>
      </div>
      <p className="mt-1 text-[13px] leading-snug text-[#c9d5e2]">{HOLDS[hold].text}</p>
      {hold === 'question' && (
        // On phones the question starts below the visible part of the sheet.
        <button
          type="button"
          className="chip mt-2.5 lg:hidden"
          onClick={() => {
            const card = document.getElementById('open-questions')
            card?.focus({ preventScroll: true })
            card?.scrollIntoView({ block: 'center' })
          }}
        >
          Show the question
        </button>
      )}
    </div>
  )
}

function TriageStatus({ analysis, stale }: { analysis: Analysis; stale: boolean }) {
  const { level, headline, action } = analysis.triage
  const { color, label } = LEVELS[level]
  const { side } = useEntry()
  const paired = useSelectedRegion()?.paired
  const incomplete = useStore((s) => (s.selectedId ? s.reviews[s.selectedId]?.incomplete : false))
  return (
    <div
      className="mx-4 mb-4 rounded-md border p-3 transition-opacity"
      style={{
        borderColor: color,
        background: `color-mix(in srgb, ${color} ${level === 'emergency' ? 22 : 9}%, transparent)`,
        opacity: stale ? 0.55 : 1,
      }}
      aria-live="polite"
      data-testid="triage"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[14px] font-semibold">{headline}</p>
        <p className="shrink-0 text-[12px] font-medium" style={{ color: level === 'emergency' ? '#fecaca' : color }}>
          {label}
        </p>
      </div>
      <p className="mt-1 text-[13px] leading-snug text-[#c9d5e2]">{action}</p>
      {analysis.may_rise && (
        <p className="mt-1 text-[13px] leading-snug text-[#fcd34d]">
          This may be more urgent. {paired && !side ? 'Choose a side above.' : 'See “Did you mean” below.'}
        </p>
      )}
      {incomplete && (
        <p className="mt-1 text-[13px] leading-snug text-[#fcd34d]">Does not cover everything you wrote.</p>
      )}
    </div>
  )
}

function SymptomForm({ region }: { region: Region }) {
  const entry = useEntry()
  const patch = useStore((s) => s.patchEntry)
  const names = useStore((s) => s.graph?.associated_symptoms) ?? {}
  const anywhere = useStore((s) => s.graph?.anywhere) ?? []
  // Text input can add a symptom this region does not normally list. Show it anyway.
  const extras = entry.associated
    .filter((id) => ![...region.associated, ...anywhere].some((a) => a.id === id))
    .map((id) => ({ id, label: names[id] ?? id }))

  return (
    <>
      <Section title="What does it feel like?">
        <div className="flex flex-wrap gap-2">
          {SENSATIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              className="chip"
              aria-pressed={entry.sensations.includes(s.id)}
              onClick={() => patch({ sensations: toggle(entry.sensations, s.id) })}
            >
              {s.label}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Do you also have any of these?">
        <div className="flex flex-wrap gap-2">
          {[...region.associated, ...extras].map((a) => (
            <button
              key={a.id}
              type="button"
              className="chip"
              aria-pressed={entry.associated.includes(a.id)}
              onClick={() => patch({ associated: toggle(entry.associated, a.id) })}
            >
              {a.label}
            </button>
          ))}
        </div>
      </Section>
      <EmergencySigns key={region.id} />
      <Section title="How did it start, and how long has it lasted?">
        <div className="segmented" role="group" aria-label="Onset">
          {ONSETS.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={entry.onset === o.id}
              onClick={() => patch({ onset: entry.onset === o.id ? null : o.id })}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="segmented mt-2 tabular-nums" role="group" aria-label="Duration">
          {DURATIONS.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-label={d.long}
              aria-pressed={entry.duration === d.id}
              onClick={() => patch({ duration: entry.duration === d.id ? null : d.id })}
            >
              {d.label}
            </button>
          ))}
        </div>
      </Section>
    </>
  )
}

function Results({ region, analysis }: { region: Region; analysis: Analysis }) {
  return (
    <>
      {analysis.red_flags.length > 0 && (
        <Section title="Red flags matched">
          <ul className="space-y-3">
            {analysis.red_flags.map((f) => (
              <li key={f.id} className="flex gap-2.5">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" style={{ color: LEVELS[f.level].color }} aria-hidden />
                <div className="text-[13px] leading-snug">
                  <p className="font-medium">{f.title}</p>
                  <p className="mt-0.5 text-soft">{f.guidance}</p>
                  <a
                    href={f.source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-signal hover:underline"
                  >
                    {f.source.title} <ExternalLink className="size-3" aria-hidden />
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="What can cause this?">
        <p className="-mt-1 mb-3 text-[13px] leading-snug text-soft">
          Compared by fixed rules. These are topics to discuss, not probabilities.
        </p>
        <div className="space-y-4">
          {analysis.differentials.map((group) => (
            <div key={group.system}>
              <h4 className="mb-1.5 text-[12px] text-soft">{group.system}</h4>
              <ul className="space-y-2">
                {group.items.map((d) => (
                  <li
                    key={d.id}
                    className="rounded-md border border-hairline p-3 text-[13px] leading-snug"
                    style={{ opacity: d.fit === 'weak' && !d.serious ? 0.72 : 1 }}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-[14px] font-medium">{d.name}</p>
                      <p className={`shrink-0 text-[12px] ${d.fit === 'strong' ? 'text-signal' : 'text-soft'}`}>
                        {FITS[d.fit]}
                      </p>
                    </div>
                    <p className="mt-1 text-soft">{d.summary}</p>
                    <p className="mt-1.5">{d.reasoning}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Referral pathway">
        <dl className="grid grid-cols-[92px_1fr] gap-x-3 gap-y-2.5 text-[13px] leading-snug">
          <dt className="text-soft">Start with</dt>
          <dd>{analysis.triage.first_contact}</dd>
          <dt className="text-soft">May involve</dt>
          <dd>{analysis.triage.specialties.join(', ')}</dd>
          <dt className="text-soft">Can be felt in</dt>
          <dd>
            <ul className="space-y-1.5">
              {region.pathways.map((p) => (
                <li key={p.id}>
                  {p.zone}
                  <span className="block text-[12px] text-soft">{p.via}</span>
                </li>
              ))}
            </ul>
          </dd>
          <dt className="text-soft">Nerve supply</dt>
          <dd>{region.innervated_by.join('; ')}</dd>
        </dl>
      </Section>
    </>
  )
}

export function InspectorPanel() {
  const status = useStore((s) => s.status)
  const loadGraph = useStore((s) => s.loadGraph)
  const region = useSelectedRegion()
  const { side } = useEntry()
  const analysis = useStore((s) => s.analysis)
  const analysisStatus = useStore((s) => s.analysisStatus)
  const runAnalysis = useStore((s) => s.runAnalysis)
  const reading = useStore((s) => s.reading)
  const hold = useHold()
  const related = useRelated(region)
  const emergency = analysis?.triage.level === 'emergency'
  const select = useStore((s) => s.select)
  const setPreset = useStore((s) => s.setPreset)
  const [collapsed, setCollapsed] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setCollapsed(false)
    scroller.current?.scrollTo({ top: 0 })
  }, [region?.id])

  return (
    <aside
      aria-label="Region inspector"
      className="glass pointer-events-auto flex min-h-0 flex-col overflow-hidden lg:absolute lg:top-4 lg:right-4 lg:bottom-4 lg:h-auto lg:max-h-none lg:w-[352px]"
      style={{ maxHeight: collapsed ? undefined : 'var(--sheet)' }}
    >
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        className="flex min-h-9 w-full shrink-0 items-center justify-center gap-1.5 text-[12px] text-soft lg:hidden"
      >
        {collapsed ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        {collapsed ? 'Show details' : 'Hide details'}
      </button>

      <div ref={scroller} className={`min-h-0 overflow-y-auto overscroll-contain ${collapsed ? 'max-lg:hidden' : ''}`}>
        {region ? (
          <header className="px-4 pt-1 pb-3 lg:pt-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-semibold">{placeName(region, side)}</h2>
                <p className="text-[13px] text-soft">{region.subtitle}</p>
              </div>
              <button
                type="button"
                aria-label="Close region"
                onClick={() => {
                  select(null)
                  setPreset('anterior')
                }}
                className="-mt-1 -mr-2 grid size-9 place-items-center rounded-md text-soft hover:text-ink"
              >
                <X className="size-4" />
              </button>
            </div>
            <dl className="mt-2.5 flex gap-5 text-[12px] tabular-nums" aria-label="Position in the model">
              {placeCoordinates(region, side).map((c) => (
                <div key={c.axis}>
                  <dt className="text-soft">{c.axis}</dt>
                  <dd className="text-[13px]">{c.value}</dd>
                </div>
              ))}
            </dl>
          </header>
        ) : (
          <header className="px-4 pt-1 pb-3 lg:pt-4">
            <h2 className="text-[18px] font-semibold">Where do you feel it?</h2>
            <p className="mt-0.5 text-[13px] leading-snug text-soft">Tap the body, choose from the list, or type it.</p>
          </header>
        )}

        {status === 'error' && (
          <div className="px-4 pb-4">
            <ErrorNotice onRetry={() => void loadGraph()}>
              The anatomy service is not reachable. Start the backend on port 8000. The 3D view still works.
            </ErrorNotice>
          </div>
        )}
        {status === 'loading' && <p className="px-4 pb-4 text-[13px] text-soft">Loading regions…</p>}

        {region?.paired && <SideChoice />}
        {region && analysisStatus === 'error' && (
          <div className="px-4 pb-4">
            <ErrorNotice onRetry={runAnalysis}>
              The red-flag check could not run, so nothing here has been checked. If you feel seriously unwell, call
              emergency services now.
            </ErrorNotice>
          </div>
        )}
        {/* First, because it may be more urgent than the result below it. */}
        {region && !emergency && <ProfileNotes related={related} />}
        {region && analysis && hold && <NotFinished hold={hold} />}
        {region && analysis && !hold && (
          <TriageStatus analysis={analysis} stale={reading || analysisStatus === 'loading'} />
        )}

        {status === 'ready' && (
          <div className="border-t border-hairline px-4 py-4">
            <SymptomInput />
          </div>
        )}

        {region ? (
          <>
            <SymptomForm region={region} />
            {analysis && !emergency && <SaveCheck region={region} />}
            {analysis && !hold && <Results region={region} analysis={analysis} />}
            {emergency && <SaveCheck region={region} />}
            {analysis && <FromProfile region={region} related={related} questions={!emergency} />}
            <p className="border-t border-hairline px-4 py-3 text-[12px] text-soft">
              For education only. This is not a medical diagnosis.
            </p>
          </>
        ) : (
          status === 'ready' && <RegionList />
        )}
        <p className="px-4 pb-4 text-[12px] leading-snug text-soft">
          Anatomy adapted from{' '}
          <a className="underline hover:text-ink" href="/anatomy/ATTRIBUTION.md" target="_blank" rel="noreferrer">
            BodyParts3D (CC BY 4.0) and Z-Anatomy (CC BY-SA 4.0)
          </a>
          .
        </p>
      </div>
    </aside>
  )
}
