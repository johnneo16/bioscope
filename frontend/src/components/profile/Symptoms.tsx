import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { durationLabel, onsetLabel, sensationLabel } from '../../lib/labels'
import { messageFor, profileApi } from '../../lib/profileApi'
import { checkChoices, checkPlace, checkStatus, inWords, isoDay, longDay, PAST_RESULT, shortDay } from '../../lib/tracking'
import type { SavedCheck } from '../../lib/types'
import { useProfile } from '../../profile'
import { useStore } from '../../store'
import { Choice, Field, Problem, RemoveEntry, Row, Screen } from './parts'

export function Symptoms() {
  const checks = useProfile((s) => s.profile?.tracking.checks) ?? []
  const graph = useStore((s) => s.graph)
  const { close } = useProfile.getState()
  const [openId, setOpenId] = useState<string | null>(null)
  const names = graph?.associated_symptoms ?? {}
  const open = checks.find((c) => c.id === openId)
  if (open) return <OneCheck key={open.id} check={open} onBack={() => setOpenId(null)} />
  return (
    <Screen
      label="Your symptoms"
      foot={
        <button type="button" className="main-action flex-1" onClick={close}>
          Check a symptom
        </button>
      }
    >
      <h1 className="panel-title">Your symptoms</h1>
      <p className="panel-intro">
        {checks.length
          ? 'Only checks you chose to save. What you typed is not kept.'
          : 'No saved checks yet. After you check a symptom, you can keep it here.'}
      </p>
      <ul className="mt-2">
        {checks.toReversed().map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => setOpenId(c.id)}
              className="flex w-full items-center gap-3 border-b border-[#1f2124] py-2.5 text-left hover:bg-signal/5"
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3 text-[14px]">
                  <span className="font-semibold">{checkPlace(c, graph)}</span>
                  <span className="shrink-0 text-soft tabular-nums">{shortDay(c.at)}</span>
                </span>
                <span className="mt-0.5 block text-[13px] leading-snug text-soft">
                  {[checkChoices(c, names), checkStatus(c)].filter(Boolean).join('. ')}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-soft" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </Screen>
  )
}

function OneCheck({ check, onBack }: { check: SavedCheck; onBack: () => void }) {
  const graph = useStore((s) => s.graph)
  const { track, checkAgain } = useProfile.getState()
  const names = graph?.associated_symptoms ?? {}
  const [gone, setGone] = useState(check.gone ?? '')
  const known = graph?.regions.some((r) => r.id === check.region_id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (body: { still?: boolean; gone?: string | null }) => {
    setBusy(true)
    setError(null)
    try {
      await track((by) => profileApi.setCheck(by, check.id, body))
    } catch (failure) {
      setError(messageFor(failure))
    }
    setBusy(false)
  }
  const rows: [string, string | null][] = [
    ['Feels', inWords(check.sensations.map(sensationLabel)) || null],
    ['Also present', inWords(check.associated.map((id) => names[id] ?? id)) || null],
    ['Started', onsetLabel(check.onset)],
    ['Lasted', durationLabel(check.duration)],
    ['Result that day', PAST_RESULT[check.level]],
  ]
  return (
    <Screen
      label={`Check of ${longDay(check.at)}`}
      foot={
        <>
          <button type="button" className="text-action" onClick={onBack}>
            Back
          </button>
          {known && (
            <button type="button" className="main-action ml-auto" onClick={() => checkAgain(check.region_id)}>
              Check again
            </button>
          )}
        </>
      }
    >
      <p className="text-[14px] text-soft">{checkPlace(check, graph)}</p>
      <h1 className="panel-title">{longDay(check.at)}</h1>
      <div className="mt-3">
        {rows.map(([label, value]) =>
          value ? (
            <Row key={label} action={<span className="block max-w-[15rem] text-right text-soft">{value}</span>}>
              {label}
            </Row>
          ) : null,
        )}
      </div>
      <Choice
        question="Is it still there?"
        options={[
          ['still', 'Still there'],
          ['gone', 'Gone'],
        ]}
        value={check.gone ? 'gone' : check.still ? 'still' : null}
        onChange={(value) => {
          if (busy) return
          const today = isoDay()
          setGone(value === 'gone' ? today : '')
          void save(value === 'gone' ? { gone: today } : { still: value === 'still' })
        }}
      />
      {check.gone && (
        <Field
          label="Gone since"
          type="date"
          min={check.at.slice(0, 10)}
          max={isoDay()}
          value={gone}
          onChange={(e) => {
            const day = e.target.value
            setGone(day)
            if (day >= check.at.slice(0, 10) && day <= isoDay()) void save({ gone: day })
          }}
          error={
            gone && gone < check.at.slice(0, 10)
              ? 'This is before the day of the check.'
              : gone > isoDay()
                ? 'This day is in the future.'
                : null
          }
        />
      )}
      <Problem>{error}</Problem>
      <p className="mt-4 text-[13px] leading-snug text-soft">
        An old result says nothing about today. If anything has changed, check again.
      </p>
      <div className="mt-4">
        <RemoveEntry
          text="Delete this check"
          what="this check"
          question="Delete this check?"
          run={async () => {
            await track((by) => profileApi.removeItem(by, 'checks', check.id))
          }}
        />
      </div>
    </Screen>
  )
}
