import { useState } from 'react'
import { isReport } from '../../lib/reports'
import type { Region } from '../../lib/types'
import { forBrief, type Related, useProfile, useTrackingChoices } from '../../profile'
import { Check } from './parts'
import { TopicItem } from './TopicItem'

/** Sourced advice that may be more urgent than the result, so it stands next to it. */
export function ProfileNotes({ related }: { related: Related }) {
  const topics = related.topics?.filter((t) => t.note) ?? []
  if (!topics.length && !related.failed) return null
  return (
    <div className="mx-4 mb-4 rounded-md border border-caution p-3 text-[13px] leading-snug" aria-live="polite">
      <p className="text-[14px] font-semibold">From your profile</p>
      {related.failed && (
        <p className="mt-1">
          Your profile could not be compared with this symptom.{' '}
          <button type="button" className="font-semibold underline" onClick={related.retry}>
            Try again
          </button>
        </p>
      )}
      {topics.map((t) => (
        <p key={t.id} className="mt-1.5">
          {t.note}{' '}
          <a href={t.source.url} target="_blank" rel="noreferrer" className="text-signal hover:underline">
            {t.source.title}
          </a>
        </p>
      ))}
    </div>
  )
}

/** More rows than this would bury the rest. */
const FEW = 5

/** Questions that link the profile to this symptom, and what may go into the brief. */
export function FromProfile({ region, related, questions }: { region: Region; related: Related; questions: boolean }) {
  const profile = useProfile((s) => s.profile)
  const inBrief = useProfile((s) => s.inBrief)
  const choices = useTrackingChoices(region.id)
  const [every, setEvery] = useState(false)
  const { setInBrief } = useProfile.getState()
  if (!profile) return null
  const points = forBrief(profile).map((p) => ({
    id: p.id,
    label: p.group === 'allergies' && p.id !== 'no_allergies' ? `Allergy: ${p.label}` : p.label,
  }))
  const tracking = choices.filter((c) => !isReport(c))
  const files = choices.filter(isReport)
  // “Add all” means what is on screen, and a ticked report is always on screen.
  const reports = files.filter((r, i) => every || i < FEW || inBrief.includes(r.id))
  const offered = [...points, ...tracking, ...reports]
  const topics = questions ? (related.topics ?? []) : []
  if (!topics.length && !offered.length) return null
  const all = offered.every((p) => inBrief.includes(p.id))
  const row = (p: { id: string; label: string }) => (
    <Check
      key={p.id}
      label={p.label}
      checked={inBrief.includes(p.id)}
      onChange={(on) => setInBrief(on ? [...inBrief, p.id] : inBrief.filter((id) => id !== p.id))}
    />
  )
  return (
    <section className="border-t border-hairline px-4 py-4">
      {topics.length > 0 && (
        <div className="mb-5">
          <h3 className="text-[13px] font-medium">From your profile</h3>
          {topics.map((t) => (
            <TopicItem key={t.id} topic={t} notes={false} />
          ))}
        </div>
      )}
      {offered.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[13px] font-medium">Add to the note for my doctor</h3>
            <button
              type="button"
              className="text-action"
              onClick={() => setInBrief(all ? [] : offered.map((p) => p.id))}
            >
              {all ? 'Remove all' : 'Add all'}
            </button>
          </div>
          {points.map(row)}
          {tracking.length > 0 && <h4 className="mt-4 text-[13px] text-soft">From your tracking</h4>}
          {tracking.map(row)}
          {reports.length > 0 && <h4 className="mt-4 text-[13px] text-soft">Reports you can bring (only the names)</h4>}
          {reports.map(row)}
          {files.length > reports.length && (
            <button type="button" className="text-action" onClick={() => setEvery(true)}>
              Show all {files.length} reports
            </button>
          )}
        </>
      )}
    </section>
  )
}
