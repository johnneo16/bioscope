import type { HealthPoint } from '../../lib/types'
import { openQuestions, useProfile, without } from '../../profile'
import { RemoveButton, Row } from './parts'

const GROUPS: { id: HealthPoint['group']; title: string; step: number }[] = [
  { id: 'conditions', title: 'Conditions', step: 1 },
  { id: 'medicines', title: 'Medicines', step: 3 },
  { id: 'allergies', title: 'Allergies', step: 3 },
  { id: 'family', title: 'In the family', step: 2 },
  { id: 'lifestyle', title: 'Lifestyle', step: 4 },
  { id: 'about', title: 'About you', step: 0 },
]

const day = (iso: string) =>
  new Date(`${iso}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** Every answer as a dated fact that can be corrected or removed. */
export function Points() {
  const profile = useProfile((s) => s.profile)
  const { toStep, answer } = useProfile.getState()
  if (!profile) return null
  return (
    <>
      {GROUPS.map(({ id, title, step }) => {
        const points = profile.points.filter((p) => p.group === id)
        if (!points.length) return null
        return (
          <section key={id} className="mt-6">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[15px] font-semibold">{title}</h2>
              <button
                type="button"
                className="text-action"
                aria-label={`Edit ${title.toLowerCase()}`}
                onClick={() => toStep(step, true)}
              >
                Edit
              </button>
            </div>
            {points.map((p) => (
              <Row
                key={p.id}
                action={
                  <span className="flex items-center gap-1">
                    <span className="text-[13px] text-soft tabular-nums">{day(p.since)}</span>
                    <RemoveButton what={p.label} onClick={() => answer(without(profile.answers, p))} />
                  </span>
                }
              >
                {p.label}
              </Row>
            ))}
          </section>
        )
      })}
    </>
  )
}

export function OpenQuestions() {
  const profile = useProfile((s) => s.profile)
  const { toStep } = useProfile.getState()
  const open = profile ? openQuestions(profile.answers) : []
  return (
    <>
      {open.length > 0 && (
        <section className="mt-8">
          <h2 className="text-[15px] font-semibold">
            {open.length === 1 ? '1 question left' : `${open.length} questions left`}
          </h2>
          <p className="mt-1 text-[13px] text-soft">Not answered never counts as “no”.</p>
          {open.map((q) => (
            <Row
              key={q.text}
              action={
                <button
                  type="button"
                  className="text-action"
                  aria-label={`Answer: ${q.text}`}
                  onClick={() => toStep(q.step, true)}
                >
                  Answer
                </button>
              }
            >
              {q.text}
            </Row>
          ))}
        </section>
      )}
    </>
  )
}
