import { useState } from 'react'
import { messageFor, profileApi } from '../../lib/profileApi'
import { clock, isoMinute, longDay, measurementName, monthsAgo, readingsOf, readingValue, timeOf } from '../../lib/tracking'
import type { Measurement } from '../../lib/types'
import { useProfile } from '../../profile'
import { Chart } from './Chart'
import { Field, Problem, RemoveEntry, Screen, useSubmit } from './parts'

type Sub = { at: 'charts' } | { at: 'add' } | { at: 'list'; kind: Measurement }

const RANGES: [number | null, string][] = [
  [3, '3 months'],
  [12, '1 year'],
  [null, 'All'],
]

export function Measurements() {
  const [sub, setSub] = useState<Sub>({ at: 'charts' })
  const back = () => setSub({ at: 'charts' })
  if (sub.at === 'add') return <AddReading onDone={back} />
  if (sub.at === 'list') return <AllReadings kind={sub.kind} onBack={back} />
  return <Charts onAdd={() => setSub({ at: 'add' })} onAll={(kind) => setSub({ at: 'list', kind })} />
}

function Charts({ onAdd, onAll }: { onAdd: () => void; onAll: (kind: Measurement) => void }) {
  const readings = useProfile((s) => s.profile?.tracking.readings) ?? []
  const kinds = useProfile((s) => s.catalog?.measurements) ?? []
  const [range, setRange] = useState<number | null>(3)
  const older = readings.length > 0 && timeOf(readings[0].at) < monthsAgo(3).getTime()
  return (
    <Screen
      label="Your measurements"
      foot={
        <button type="button" className="main-action flex-1" onClick={onAdd}>
          Add a reading
        </button>
      }
    >
      <h1 className="panel-title">Your measurements</h1>
      {!readings.length && (
        <p className="panel-intro">
          No readings yet. You can keep blood pressure, weight, pulse and blood sugar here, and take them to your doctor.
        </p>
      )}
      {older && (
        <div role="group" aria-label="Time shown" className="segmented segmented--tall mt-4">
          {RANGES.map(([months, label]) => (
            <button key={label} type="button" aria-pressed={range === months} onClick={() => setRange(months)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {kinds.map((kind) => {
        const list = readingsOf(readings, kind.id)
        return list.length ? (
          <Chart key={kind.id} kind={kind} readings={list} range={range} oldest={readings[0].at} onAll={() => onAll(kind)} />
        ) : null
      })}
      <p className="mt-6 text-[13px] leading-snug text-soft">
        BioScope shows your readings and does not judge them. It will not warn you about a high or low one. Ask your doctor
        which numbers are right for you.
      </p>
    </Screen>
  )
}

function AllReadings({ kind, onBack }: { kind: Measurement; onBack: () => void }) {
  const readings = useProfile((s) => s.profile?.tracking.readings) ?? []
  const { track } = useProfile.getState()
  const list = readingsOf(readings, kind.id).toReversed()
  return (
    <Screen
      label={`All readings, ${kind.label}`}
      foot={
        <button type="button" className="text-action" onClick={onBack}>
          Back to measurements
        </button>
      }
    >
      <h1 className="panel-title">{measurementName(kind)}</h1>
      <p className="panel-intro">
        {list.length} {list.length === 1 ? 'reading' : 'readings'}, the newest first.
      </p>
      <div className="mt-2">
        {list.map((r) => (
          <RemoveEntry
            key={r.id}
            what={`reading of ${longDay(r.at)}, ${clock(r.at)}`}
            question="Remove this reading?"
            run={() => track((by) => profileApi.removeItem(by, 'readings', r.id))}
          >
            <span className="tabular-nums">
              {readingValue(r)} <span className="text-soft">{kind.unit}</span>
              <span className="block text-[13px] text-soft">
                {longDay(r.at)}, {clock(r.at)}
              </span>
            </span>
          </RemoveEntry>
        ))}
      </div>
    </Screen>
  )
}

const number = (text: string) => (text.trim() === '' ? Number.NaN : Number(text.replace(',', '.')))
const within = (n: number, { min, max }: { min: number; max: number }) => n >= min && n <= max

function AddReading({ onDone }: { onDone: () => void }) {
  const kinds = useProfile((s) => s.catalog?.measurements) ?? []
  const readings = useProfile((s) => s.profile?.tracking.readings) ?? []
  const { track, close } = useProfile.getState()
  const labels = [...new Set(kinds.map((k) => k.label))]
  const [label, setLabel] = useState(labels[0])
  const units = kinds.filter((k) => k.label === label)
  // The unit used last is offered again. The first time the person must choose.
  const last = readings.findLast((r) => units.some((u) => u.id === r.kind))?.kind
  const [unit, setUnit] = useState<string | null>(null)
  const kind = units.length === 1 ? units[0] : units.find((u) => u.id === (unit ?? last))
  const [value, setValue] = useState('')
  const [lower, setLower] = useState('')
  const [at, setAt] = useState(() => isoMinute())

  const { busy, error, setError, submit } = useSubmit(async () => {
    if (!kind) return setError('Choose the unit that your meter shows.')
    const upper = number(value)
    const low = kind.lower ? number(lower) : null
    if (!within(upper, kind)) return setError(`Type ${kind.min} to ${kind.max} ${kind.unit}.`)
    if (kind.lower && !within(low!, kind.lower))
      return setError(`Type ${kind.lower.min} to ${kind.lower.max} for the lower number.`)
    if (low !== null && low >= upper) return setError('The upper number must be higher than the lower one.')
    if (!at) return setError('Choose the day and time.')
    if (at > isoMinute()) return setError('This time is in the future.')
    await track((by) => profileApi.addReading(by, { kind: kind.id, value: upper, lower: low, at }))
    if (useProfile.getState().profile) onDone()
  }, messageFor)

  const field = { inputMode: 'decimal', autoComplete: 'off', maxLength: 8, className: 'mt-6' } as const
  return (
    <form onSubmit={submit} onInput={() => setError(null)} noValidate className="contents">
      <Screen
        label="Add a reading"
        foot={
          <>
            <button type="button" className="text-action" onClick={onDone}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="main-action ml-auto">
              {busy ? 'Saving' : 'Save reading'}
            </button>
          </>
        }
      >
        <h1 className="panel-title">Add a reading</h1>
        <h2 id="measured" className="mt-6 text-[14px] font-medium">
          What did you measure?
        </h2>
        <div role="group" aria-labelledby="measured" className="mt-2 grid grid-cols-2 gap-2">
          {labels.map((name) => (
            <button
              key={name}
              type="button"
              className="pick"
              aria-pressed={name === label}
              onClick={() => {
                setLabel(name)
                setValue('')
                setLower('')
                setError(null)
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {units.length > 1 && (
          <div className="mt-6">
            <h2 id="unit" className="text-[14px] font-medium">
              Which unit does your meter show?
            </h2>
            <div role="group" aria-labelledby="unit" className="segmented segmented--tall mt-2">
              {units.map((u) => (
                <button key={u.id} type="button" aria-pressed={kind?.id === u.id} onClick={() => setUnit(u.id)}>
                  {u.unit}
                </button>
              ))}
            </div>
          </div>
        )}
        {units[0]?.lower ? (
          <div className="grid grid-cols-2 gap-3">
            <Field {...field} label="Upper number" value={value} onChange={(e) => setValue(e.target.value)} />
            <Field {...field} label="Lower number" value={lower} onChange={(e) => setLower(e.target.value)} />
          </div>
        ) : (
          <Field
            {...field}
            label={kind ? `${label}, ${kind.unit}` : (label ?? '')}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
        <Field label="When" type="datetime-local" max={isoMinute()} value={at} onChange={(e) => setAt(e.target.value)} />
        <Problem>{error}</Problem>
        <p className="mt-4 text-[13px] text-soft">
          Feel unwell right now?{' '}
          <button type="button" className="text-action text-[13px]!" onClick={close}>
            Check a symptom
          </button>
        </p>
      </Screen>
    </form>
  )
}
