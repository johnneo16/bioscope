import { Check as Tick } from 'lucide-react'
import { durationLabel, onsetLabel } from '../../lib/labels'
import { messageFor } from '../../lib/profileApi'
import { placeName } from '../../lib/sides'
import { checkSigns, inWords } from '../../lib/tracking'
import type { Region } from '../../lib/types'
import { useProfile } from '../../profile'
import { useEntry, useHold, useStore } from '../../store'
import { Problem, Row, useSubmit } from './parts'

/** Offers to keep a finished check. Nothing is saved without a click. */
export function SaveCheck({ region }: { region: Region }) {
  const entry = useEntry()
  const hold = useHold()
  const names = useStore((s) => s.graph?.associated_symptoms) ?? {}
  const ready = useStore((s) => s.analysisStatus === 'ready' && !s.reading)
  const usable = useStore((s) => s.analysis?.has_input ?? false)
  const checks = useProfile((s) => s.profile?.tracking.checks)
  const savedCheck = useProfile((s) => s.savedCheck)
  const skipped = useProfile((s) => s.notNow === region.id)
  const { saveCheck, skipCheck, open, go } = useProfile.getState()
  const key = JSON.stringify([region.id, entry])
  // It may have been deleted from the history since.
  const saved = savedCheck?.region === region.id && checks?.some((c) => c.id === savedCheck.id) ? savedCheck : null
  const { busy, error, submit } = useSubmit(() => saveCheck(region.id, key), messageFor)
  if (!checks || !usable || hold) return null

  if (saved?.key === key)
    return (
      <section className="flex items-center justify-between gap-3 border-t border-hairline px-4 py-2" aria-live="polite">
        <p className="flex items-center gap-2 text-[13px]">
          <Tick className="size-4 text-signal" aria-hidden /> Saved to your history
        </p>
        <button
          type="button"
          className="text-action"
          onClick={async () => {
            await open()
            if (useProfile.getState().profile) go('symptoms')
          }}
        >
          Open history
        </button>
      </section>
    )
  if (skipped && !saved)
    return (
      <section className="border-t border-hairline px-4 py-1">
        <button type="button" className="text-action" onClick={() => skipCheck('')}>
          Save to history
        </button>
      </section>
    )
  const choices = [...checkSigns(entry, names), onsetLabel(entry.onset), durationLabel(entry.duration)].filter((x) => x !== null)
  return (
    <section className="border-t border-hairline px-4 py-4">
      <h3 className="text-[13px] font-medium">{saved ? 'Your choices changed' : 'Keep this in your history?'}</h3>
      <p className="mt-1 text-[13px] leading-snug text-soft">
        {saved
          ? 'The saved check still has the earlier ones.'
          : 'Saves the place, your choices, the date and this result. Not the text you typed.'}
      </p>
      <div className="mt-1">
        <Row action={<span className="text-soft">{placeName(region, entry.side)}</span>}>Place</Row>
        <Row action={<span className="block max-w-[13rem] text-right text-soft">{inWords(choices)}</span>}>Choices</Row>
      </div>
      <Problem>{error}</Problem>
      <div className="mt-3 flex items-center justify-between gap-3">
        {saved ? (
          <span />
        ) : (
          <button type="button" className="text-action" onClick={() => skipCheck(region.id)}>
            Not now
          </button>
        )}
        <button type="button" className="main-action" disabled={busy || !ready} onClick={() => void submit()}>
          {busy ? 'Saving' : saved ? 'Update saved check' : 'Save to history'}
        </button>
      </div>
    </section>
  )
}
