import { ExternalLink, TriangleAlert } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { durationLabel, FITS, LEVELS, onsetLabel, sensationLabel } from '../lib/labels'
import type { Hold } from '../lib/review'
import { placeCoordinates, placeName } from '../lib/sides'
import type { Analysis, Region } from '../lib/types'
import type { Related } from '../profile'
import { type Step, useEntry, useHold, useStore } from '../store'
import { FromProfile } from './profile/FromProfile'
import { SaveCheck } from './profile/SaveCheck'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-hairline px-4 py-5 lg:px-6">
      <h3 className="mb-2.5 text-[15px] font-semibold">{title}</h3>
      {children}
    </section>
  )
}

const HOLDS: Record<Hold, { headline: string; text: string; step: Step; action: string }> = {
  side: {
    headline: 'Which side is it?',
    text: 'The advice can be more urgent when both sides are affected.',
    step: 'feel',
    action: 'Choose a side',
  },
  question: {
    headline: 'One question is still open',
    text: 'Your words may mean something that changes the advice.',
    step: 'check',
    action: 'Show the question',
  },
  empty: {
    headline: 'We did not find a symptom in your words',
    text: 'So nothing has been checked yet. Please pick your symptoms.',
    step: 'more',
    action: 'Pick symptoms',
  },
  unread: {
    headline: 'Your last words were not read',
    text: 'Try again, or pick your symptoms. If you feel seriously unwell, call emergency services now.',
    step: 'more',
    action: 'Go back to it',
  },
}

/** Takes the place of a calm result that does not cover what the person wrote. */
function NotFinished({ hold }: { hold: Hold }) {
  const edit = useStore((s) => s.edit)
  const { headline, text, step, action } = HOLDS[hold]
  return (
    <div className="px-4 pt-2 pb-6 lg:px-6" aria-live="polite" data-testid="not-finished">
      <h2 className="panel-title">{headline}</h2>
      <p className="panel-intro">{text}</p>
      <button type="button" className="main-action mt-5" onClick={() => edit(step)}>
        {action}
      </button>
    </div>
  )
}

/** Shown above a question while the answers so far already need care today. */
export function UrgentSoFar({ analysis }: { analysis: Analysis }) {
  return (
    <div role="status" className="mb-5 rounded-md border border-caution bg-caution/10 p-3 text-[13px] leading-snug">
      <p className="text-[14px] font-semibold">{analysis.triage.headline}</p>
      <p className="mt-0.5">Your answers already show this. Continue for the reason.</p>
    </div>
  )
}

function Advice({ analysis, stale }: { analysis: Analysis; stale: boolean }) {
  const { level, headline, action, first_contact } = analysis.triage
  const { color } = LEVELS[level]
  const { side } = useEntry()
  const edit = useStore((s) => s.edit)
  const review = useStore((s) => (s.selectedId ? s.reviews[s.selectedId] : undefined))
  const paired = useStore((s) => s.graph?.regions.find((r) => r.id === s.selectedId)?.paired)
  return (
    <div
      className="mx-4 mb-5 rounded-md border p-4 transition-opacity lg:mx-6"
      style={{
        borderColor: color,
        background: `color-mix(in srgb, ${color} ${level === 'emergency' ? 22 : 9}%, transparent)`,
        opacity: stale ? 0.55 : 1,
      }}
      aria-live="polite"
      data-testid="triage"
    >
      <h2 className="panel-title">{headline}</h2>
      <p className="mt-2 text-[15px] leading-snug">{action}</p>
      {level !== 'emergency' && <p className="mt-2 text-[14px] leading-snug text-soft">Who to see: {first_contact}</p>}
      {!analysis.has_input && (
        <p className="mt-2 text-[14px] leading-snug text-soft">
          You did not pick any symptoms, so this is only general advice for this place.
        </p>
      )}
      {analysis.may_rise && (
        <p className="mt-2 text-[14px] leading-snug text-[#fcd34d]">
          This may be more urgent.{' '}
          <button type="button" className="underline" onClick={() => edit(paired && !side ? 'feel' : 'check')}>
            Answer one more question
          </button>
        </p>
      )}
      {review?.incomplete && (
        <p className="mt-2 text-[14px] leading-snug text-[#fcd34d]">
          We could not check everything you wrote
          {review.notCovered.length > 0 && `: ${review.notCovered.map((q) => `“${q}”`).join(', ')}`}. Tell your doctor
          about it.
        </p>
      )}
    </div>
  )
}

function Answers({ region }: { region: Region }) {
  const entry = useEntry()
  const names = useStore((s) => s.graph?.associated_symptoms) ?? {}
  const edit = useStore((s) => s.edit)
  const leave = useStore((s) => s.leave)
  const rows: { label: string; value: string; change: () => void }[] = [
    { label: 'Place', value: placeName(region, entry.side), change: leave },
    { label: 'Feels', value: entry.sensations.map(sensationLabel).join(', '), change: () => edit('feel') },
    { label: 'Also', value: entry.associated.map((id) => names[id] ?? id).join(', '), change: () => edit('more') },
    {
      label: 'Started',
      value: [onsetLabel(entry.onset), durationLabel(entry.duration)].filter(Boolean).join(', '),
      change: () => edit('when'),
    },
  ]
  return (
    <Section title="What you told us">
      {rows.map((r) => (
        <div key={r.label} className="line-row">
          <span className="w-14 shrink-0 text-soft">{r.label}</span>
          <span className="min-w-0 flex-1 py-2">{r.value || <span className="text-soft">Nothing chosen</span>}</span>
          <button type="button" aria-label={`Change: ${r.label}`} className="text-action shrink-0" onClick={r.change}>
            Change
          </button>
        </div>
      ))}
    </Section>
  )
}

function Causes({ analysis }: { analysis: Analysis }) {
  const [every, setEvery] = useState(false)
  const all = analysis.differentials.flatMap((g) => g.items)
  // A serious cause is never tucked away, even when nothing points to it so far.
  const main = all.filter((d) => d.serious || d.fit !== 'weak')
  const shown = every ? all : main
  return (
    <Section title="What can cause this?">
      <p className="-mt-1 mb-3 text-[14px] leading-snug text-soft">
        This is not a diagnosis. These are things to ask your doctor about.
      </p>
      <ul className="space-y-2">
        {shown.map((d) => (
          <li key={d.id} className="rounded-md border border-hairline p-3 text-[14px] leading-snug">
            <p className="text-[15px] font-medium">{d.name}</p>
            <p className="mt-1">{d.summary}</p>
            <p className="mt-1.5 text-[13px] text-soft">
              {FITS[d.fit] && `${FITS[d.fit]}. `}
              {d.reasoning}
            </p>
          </li>
        ))}
      </ul>
      {shown.length < all.length && (
        <button type="button" className="text-action" onClick={() => setEvery(true)}>
          Show {all.length - shown.length} more
        </button>
      )}
    </Section>
  )
}

/** Kept for the doctor, out of the way of everybody else. */
function Details({ region, analysis }: { region: Region; analysis: Analysis }) {
  const { side } = useEntry()
  return (
    <details className="border-t border-hairline px-4 py-3 lg:px-6">
      <summary className="flex min-h-10 cursor-pointer items-center text-[14px] text-soft hover:text-ink">
        Medical details
      </summary>
      <dl className="grid grid-cols-[104px_1fr] gap-x-3 gap-y-2.5 pb-2 text-[13px] leading-snug">
        <dt className="text-soft">Specialists</dt>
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
        <dt className="text-soft">Point in the model</dt>
        <dd className="tabular-nums">
          {placeCoordinates(region, side)
            .map((c) => `${c.axis} ${c.value}`)
            .join(', ')}
        </dd>
      </dl>
    </details>
  )
}

export function ResultView({ region, analysis, related }: { region: Region; analysis: Analysis; related: Related }) {
  const hold = useHold()
  const stale = useStore((s) => s.reading || s.analysisStatus === 'loading')
  const emergency = analysis.triage.level === 'emergency'
  if (hold) return <NotFinished hold={hold} />
  return (
    <>
      <Advice analysis={analysis} stale={stale} />
      {analysis.red_flags.length > 0 && (
        <Section title="Why we say this">
          <ul className="space-y-3">
            {analysis.red_flags.map((f) => (
              <li key={f.id} className="flex gap-2.5">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" style={{ color: LEVELS[f.level].color }} aria-hidden />
                <div className="text-[14px] leading-snug">
                  <p className="font-medium">{f.title}</p>
                  <p className="mt-0.5 text-soft">{f.guidance}</p>
                  <a
                    href={f.source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-[13px] text-signal hover:underline"
                  >
                    {f.source.title} <ExternalLink className="size-3" aria-hidden />
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Answers region={region} />
      <Causes analysis={analysis} />
      <SaveCheck region={region} />
      <FromProfile region={region} related={related} questions={!emergency} />
      <Details region={region} analysis={analysis} />
    </>
  )
}
