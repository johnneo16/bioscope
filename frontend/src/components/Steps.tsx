import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { DURATIONS, durationLabel, ONSETS, onsetLabel, SENSATIONS, sensationLabel } from '../lib/labels'
import { placeName, SIDES } from '../lib/sides'
import type { Region } from '../lib/types'
import { toggle, useEntry, useStore } from '../store'
import { Check } from './profile/parts'
import { ReviewCards } from './ReviewCards'
import { SlowNote, SymptomInput } from './SymptomInput'

function Question({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <>
      <h2 className="panel-title">{title}</h2>
      {hint && <p className="panel-intro">{hint}</p>}
      <div className="mt-4">{children}</div>
    </>
  )
}

function SideChoice() {
  const { side } = useEntry()
  const patch = useStore((s) => s.patchEntry)
  return (
    <div className="mb-5">
      <h3 id="side-question" className="mb-2 text-[14px] font-medium">
        Which side?
      </h3>
      <div className="segmented segmented--tall" role="group" aria-labelledby="side-question">
        {SIDES.map((s) => (
          <button key={s.id} type="button" aria-pressed={side === s.id} onClick={() => patch({ side: s.id })}>
            {s.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** What was understood, next to the person's own words. Wrong lines can be removed. */
export function CheckStep({ region }: { region: Region }) {
  const entry = useEntry()
  const patch = useStore((s) => s.patchEntry)
  const leave = useStore((s) => s.leave)
  const names = useStore((s) => s.graph?.associated_symptoms) ?? {}
  const parsed = useStore((s) => (s.lastRead?.region === region.id ? s.lastRead.parsed : null))
  const label = (id: string) => names[id] ?? SENSATIONS.find((s) => s.id === id)?.label ?? id
  const rows = [
    ...entry.sensations.map((id) => ({
      id,
      label: sensationLabel(id),
      drop: () => patch({ sensations: toggle(entry.sensations, id) }),
    })),
    ...entry.associated.map((id) => ({
      id,
      label: label(id),
      drop: () => patch({ associated: toggle(entry.associated, id) }),
    })),
    ...(entry.onset ? [{ id: 'onset', label: `Started: ${onsetLabel(entry.onset)?.toLowerCase()}`, drop: () => patch({ onset: null }) }] : []),
    ...(entry.duration
      ? [{ id: 'duration', label: `Lasted: ${durationLabel(entry.duration)?.toLowerCase()}`, drop: () => patch({ duration: null }) }]
      : []),
  ]
  return (
    <Question
      title="Did we understand you?"
      hint={rows.length ? 'Remove anything that is wrong. You can add more in a moment.' : undefined}
    >
      <div className="line-row justify-between">
        <span>
          <span className="block text-[13px] text-soft">Place</span>
          {placeName(region, entry.side)}
        </span>
        <button type="button" className="text-action" onClick={leave}>
          Change
        </button>
      </div>
      {rows.map((r) => {
        const quote = parsed?.quotes[r.id]
        return (
          <div key={r.id} className="line-row justify-between py-1.5">
            <span className="min-w-0">
              {r.label}
              {quote && <span className="block text-[13px] break-words text-soft">You wrote “{quote}”</span>}
            </span>
            <button
              type="button"
              aria-label={`Remove ${r.label}`}
              onClick={r.drop}
              className="-mr-2 grid size-10 shrink-0 place-items-center text-soft hover:text-ink"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        )
      })}
      {!rows.length && (
        <p className="mt-4 text-[14px] leading-snug">
          We found the place, but no symptom we know. The next questions will ask about it.
        </p>
      )}
      {!!parsed?.negated.length && (
        <p className="mt-3 text-[13px] text-soft">You do not have: {parsed.negated.map(label).join(', ').toLowerCase()}.</p>
      )}
      {parsed?.ai_unavailable && (
        <div className="mt-3">
          <SlowNote />
        </div>
      )}
      <ReviewCards />
      {region.paired && (
        <div className="mt-5">
          <SideChoice />
        </div>
      )}
    </Question>
  )
}

/** The same signs in every place, because they are an emergency wherever they are. */
export function SignsStep() {
  const signs = useStore((s) => s.graph?.anywhere) ?? []
  const entry = useEntry()
  const patch = useStore((s) => s.patchEntry)
  return (
    <Question title="Do you have any of these right now?" hint="These need emergency help, so we ask first.">
      {signs.map((s) => (
        <Check
          key={s.id}
          label={s.label}
          checked={entry.associated.includes(s.id)}
          onChange={() => patch({ associated: toggle(entry.associated, s.id) })}
        />
      ))}
    </Question>
  )
}

export function FeelStep({ region }: { region: Region }) {
  const entry = useEntry()
  const patch = useStore((s) => s.patchEntry)
  return (
    <Question title="How does it feel?" hint="Tick all that fit. If none do, just continue.">
      {region.paired && <SideChoice />}
      {SENSATIONS.map((s) => (
        <Check
          key={s.id}
          label={s.label}
          checked={entry.sensations.includes(s.id)}
          onChange={() => patch({ sensations: toggle(entry.sensations, s.id) })}
        />
      ))}
    </Question>
  )
}

export function MoreStep({ region }: { region: Region }) {
  const entry = useEntry()
  const patch = useStore((s) => s.patchEntry)
  const names = useStore((s) => s.graph?.associated_symptoms) ?? {}
  const anywhere = useStore((s) => s.graph?.anywhere) ?? []
  // Text can add a symptom this place does not list, and a sign ticked by mistake must be easy to untick.
  const extras = entry.associated
    .filter((id) => !region.associated.some((a) => a.id === id))
    .map((id) => ({ id, label: anywhere.find((a) => a.id === id)?.label ?? names[id] ?? id }))
  return (
    <Question title="Anything else you noticed?" hint="Tick all that fit. If none do, just continue.">
      {[...extras, ...region.associated].map((a) => (
        <Check
          key={a.id}
          label={a.label}
          checked={entry.associated.includes(a.id)}
          onChange={() => patch({ associated: toggle(entry.associated, a.id) })}
        />
      ))}
      <div className="mt-6">
        <SymptomInput first={false} />
      </div>
    </Question>
  )
}

function Pick<T extends string>({
  name,
  title,
  options,
  value,
  onPick,
}: {
  name: string
  title: string
  options: { id: T; label: string }[]
  value: T | null
  onPick: (value: T | null) => void
}) {
  return (
    <div role="group" aria-labelledby={name} className="mb-6">
      <h3 id={name} className="mb-2 text-[14px] font-medium">
        {title}
      </h3>
      <div className="grid gap-2">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            className="pick"
            aria-pressed={value === o.id}
            onClick={() => onPick(value === o.id ? null : o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function WhenStep() {
  const entry = useEntry()
  const patch = useStore((s) => s.patchEntry)
  return (
    <Question title="When did it start?" hint="If you are not sure, just continue.">
      <Pick name="onset" title="It started" options={ONSETS} value={entry.onset} onPick={(onset) => patch({ onset })} />
      <Pick
        name="duration"
        title="It has lasted"
        options={DURATIONS.map((d) => ({ id: d.id, label: d.long }))}
        value={entry.duration}
        onPick={(duration) => patch({ duration })}
      />
    </Question>
  )
}
