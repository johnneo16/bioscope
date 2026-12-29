import { useState } from 'react'
import { messageFor, profileApi, ProfileFailure } from '../../lib/profileApi'
import { courseLine, isoDay, monthsAgo, timeOf } from '../../lib/tracking'
import type { Course, CourseInput, Dose } from '../../lib/types'
import { useProfile } from '../../profile'
import { useWidth } from './Chart'
import { Choice, Field, Problem, RemoveEntry, Screen, useSubmit } from './parts'

export function Medicines() {
  const courses = useProfile((s) => s.profile?.tracking.medicines) ?? []
  const [edit, setEdit] = useState<string | 'new' | null>(null)
  const open = courses.find((c) => c.id === edit)
  const back = () => setEdit(null)
  if (edit === 'new') return <AddMedicine onDone={back} />
  if (open) return <ChangeMedicine key={open.id} course={open} onDone={back} />
  const current = courses.filter((c) => !c.stopped)
  const stopped = courses.filter((c) => c.stopped).toReversed()
  const list = (items: Course[]) => items.map((c) => <Timeline key={c.id} course={c} onEdit={() => setEdit(c.id)} />)
  return (
    <Screen
      label="Your medicines"
      foot={
        <button type="button" className="main-action flex-1" onClick={() => setEdit('new')}>
          Add a medicine
        </button>
      }
    >
      <h1 className="panel-title">Your medicines</h1>
      <p className="panel-intro">
        What you took and when. BioScope does not check doses, or whether medicines go together.
      </p>
      {!courses.length && <p className="mt-4 text-[14px]">No medicines on your list yet.</p>}
      {courses.length > 0 && (
        <p className="mt-5 flex justify-between text-[12px] text-soft">
          <span>{axisStart().toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</span>
          <span>Today</span>
        </p>
      )}
      {list(current)}
      {stopped.length > 0 && <h2 className="mt-7 text-[15px] font-semibold">Stopped</h2>}
      {list(stopped)}
    </Screen>
  )
}

function axisStart() {
  const d = monthsAgo(11)
  return new Date(d.getFullYear(), d.getMonth(), 1)
}

/** One bar for each dose over the last year. Dotted where the person has not given a date. */
function Timeline({ course, onEdit }: { course: Course; onEdit: () => void }) {
  const [box, width] = useWidth()
  const from = axisStart().getTime()
  const today = timeOf(isoDay())
  const x = (t: number) => (Math.max(0, t - from) / (today - from)) * width
  const known = (d: Dose) => timeOf(d.start ?? d.noted)
  const finish = course.end ?? course.stopped
  const last = finish ? timeOf(finish) : today
  const parts = course.doses.map((d, i) => {
    const next = course.doses[i + 1]
    return {
      text: d.dose,
      from: known(d),
      to: next ? known(next) : last,
      open: !!course.stopped && !course.end && !next,
    }
  })
  const before = course.doses[0].start ? null : parts[0].from
  const visible = parts.filter((p) => p.to >= from)
  return (
    <div ref={box} className="border-b border-[#1f2124] py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold break-words">{course.name}</h3>
          <p className="mt-0.5 text-[13px] break-words text-soft">{courseLine(course)}</p>
        </div>
        <button type="button" className="text-action -my-2" aria-label={`Edit ${course.name}`} onClick={onEdit}>
          Edit
        </button>
      </div>
      {width > 0 && visible.length > 0 && (
        <svg width={width} height={28} className="chart mt-2" aria-hidden>
          {before !== null && before > from && <line className="chart-unknown" x1={2} x2={Math.max(2, x(before) - 4)} y1={6} y2={6} />}
          {visible.map((p, i) => {
            const a = x(p.from)
            const w = Math.max(4, x(p.to) - a - (p.to < last ? 2 : 0))
            // A bar that starts today would otherwise be drawn outside the picture.
            const left = Math.min(a, width - w)
            return (
              <g key={i}>
                {p.open ? (
                  <line className="chart-unknown" x1={left + 2} x2={left + w} y1={6} y2={6} />
                ) : (
                  <rect x={left} y={2} width={w} height={8} rx={4} />
                )}
                {p.text && w > p.text.length * 7 && (
                  <text x={left + 2} y={25}>
                    {p.text}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      )}
    </div>
  )
}

const inOrder = (c: CourseInput) => {
  const known = [...c.doses.map((d) => d.start), c.end].filter((d) => d !== null)
  return known.every((d, i) => d <= isoDay() && (i === 0 || known[i - 1] <= d))
}

/** Saves one medicine, after the checks that the server repeats. */
function useSave(onDone: () => void, id?: string) {
  const { track } = useProfile.getState()
  return async (input: CourseInput) => {
    if (!inOrder(input)) throw new Error('dates')
    await track((by) => (id ? profileApi.setMedicine(by, id, input) : profileApi.addMedicine(by, input)), true)
    if (useProfile.getState().profile) onDone()
  }
}

const problem = (error: unknown) =>
  error instanceof ProfileFailure ? messageFor(error) : 'The dates are not in order, or one is in the future.'

const DATE_HINT = 'Leave it empty if you do not know.'
const text = { autoComplete: 'off', maxLength: 80 } as const

function Foot({ busy, label, onCancel }: { busy: boolean; label: string; onCancel: () => void }) {
  return (
    <>
      <button type="button" className="text-action" onClick={onCancel}>
        Cancel
      </button>
      <button type="submit" disabled={busy} className="main-action ml-auto">
        {busy ? 'Saving' : label}
      </button>
    </>
  )
}

function AddMedicine({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('')
  const [dose, setDose] = useState('')
  const [start, setStart] = useState('')
  const save = useSave(onDone)
  const { busy, error, setError, submit } = useSubmit(async () => {
    if (!name.trim()) return setError('Type the name of the medicine.')
    await save({
      name: name.trim(),
      doses: [{ dose: dose.trim(), start: start || null, noted: isoDay() }],
      stopped: null,
      end: null,
    })
  }, problem)
  return (
    <form onSubmit={submit} onInput={() => setError(null)} noValidate className="contents">
      <Screen label="Add a medicine" foot={<Foot busy={busy} label="Save medicine" onCancel={onDone} />}>
        <h1 className="panel-title">Add a medicine</h1>
        <Field {...text} label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <Field {...text} label="Dose" hint="For example 5 mg, once a day" value={dose} onChange={(e) => setDose(e.target.value)} />
        <Field label="Taken since" type="date" max={isoDay()} hint={DATE_HINT} value={start} onChange={(e) => setStart(e.target.value)} />
        <Problem>{error}</Problem>
      </Screen>
    </form>
  )
}

function ChangeMedicine({ course, onDone }: { course: Course; onDone: () => void }) {
  const [what, setWhat] = useState<'dose' | 'stopped' | 'mistake' | null>(course.stopped ? 'mistake' : null)
  const [dose, setDose] = useState('')
  const [when, setWhen] = useState(isoDay())
  const [draft, setDraft] = useState<CourseInput>(() => {
    const { id: _, ...input } = course
    return input
  })
  const save = useSave(onDone, course.id)
  const { track } = useProfile.getState()
  const { busy, error, setError, submit } = useSubmit(async () => {
    const { id: _, ...now } = course
    if (what === null) return setError('Choose what changed.')
    if (what === 'dose') {
      if (!dose.trim()) return setError('Type the new dose.')
      if (dose.trim() === course.doses.at(-1)!.dose) return setError('This is the dose already on your list.')
      return save({ ...now, doses: [...now.doses, { dose: dose.trim(), start: when || null, noted: isoDay() }] })
    }
    if (what === 'stopped') return save({ ...now, stopped: isoDay(), end: when || null })
    if (!draft.name.trim()) return setError('Type the name of the medicine.')
    await save({ ...draft, name: draft.name.trim(), doses: draft.doses.map((d) => ({ ...d, dose: d.dose.trim() })) })
  }, problem)
  const setAt = (i: number, patch: Partial<Dose>) =>
    setDraft((d) => ({ ...d, doses: d.doses.map((x, k) => (k === i ? { ...x, ...patch } : x)) }))
  return (
    <form onSubmit={submit} onInput={() => setError(null)} noValidate className="contents">
      <Screen label={`Change ${course.name}`} foot={<Foot busy={busy} label="Save change" onCancel={onDone} />}>
        <h1 className="panel-title break-words">{course.name}</h1>
        <p className="panel-intro break-words">{courseLine(course)}</p>
        {!course.stopped && (
          <Choice
            question="What changed?"
            options={[
              ['dose', 'New dose'],
              ['stopped', 'Stopped'],
              ['mistake', 'A mistake'],
            ]}
            value={what}
            onChange={(value) => {
              setWhat(value)
              setError(null)
            }}
          />
        )}
        {what === 'dose' && (
          <Field {...text} label="New dose" placeholder="For example 5 mg" value={dose} onChange={(e) => setDose(e.target.value)} />
        )}
        {(what === 'dose' || what === 'stopped') && (
          <>
            <Field
              label={what === 'dose' ? 'From when' : 'Last day taken'}
              type="date"
              max={isoDay()}
              hint={DATE_HINT}
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
            <p className="mt-4 text-[13px] leading-snug text-soft">
              This only records a change. Talk to your doctor before you change or stop a medicine.
            </p>
          </>
        )}
        {what === 'mistake' && (
          <>
            <p className="mt-4 text-[13px] leading-snug text-soft">Corrects what is written here. It is not kept as a change.</p>
            <Field {...text} label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            {draft.doses.map((d, i) => (
              <fieldset key={i} className="mt-2">
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    {...text}
                    className="mt-4"
                    label={draft.doses.length > 1 ? `Dose ${i + 1}` : 'Dose'}
                    value={d.dose}
                    onChange={(e) => setAt(i, { dose: e.target.value })}
                  />
                  <Field
                    className="mt-4"
                    label="From when"
                    type="date"
                    max={isoDay()}
                    value={d.start ?? ''}
                    onChange={(e) => setAt(i, { start: e.target.value || null })}
                  />
                </div>
                {draft.doses.length > 1 && (
                  <button
                    type="button"
                    className="text-action"
                    onClick={() => setDraft({ ...draft, doses: draft.doses.filter((_, k) => k !== i) })}
                  >
                    Remove dose {i + 1}
                  </button>
                )}
              </fieldset>
            ))}
            {draft.stopped && (
              <Field
                label="Last day taken"
                type="date"
                max={isoDay()}
                value={draft.end ?? ''}
                onChange={(e) => setDraft({ ...draft, end: e.target.value || null })}
              />
            )}
            <p className="mt-2 text-[13px] text-soft">Leave a date empty if you do not know it.</p>
          </>
        )}
        <Problem>{error}</Problem>
        {what === 'mistake' && (
          <div className="mt-6">
            <RemoveEntry
              text="Delete this medicine"
              what="this medicine"
              question="Delete it with all its dates?"
              run={async () => {
                await track((by) => profileApi.removeItem(by, 'medicines', course.id), true)
                if (useProfile.getState().profile) onDone()
              }}
            />
          </div>
        )}
      </Screen>
    </form>
  )
}
