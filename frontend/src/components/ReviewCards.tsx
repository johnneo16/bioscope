import { type ReactNode, useRef } from 'react'
import { durationLabel, onsetLabel, sensationLabel } from '../lib/labels'
import { openSuggestions } from '../lib/review'
import { SIDES } from '../lib/sides'
import { toggle, useEntry, useStore, useUnplacedSigns } from '../store'

export function ReviewCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-3 rounded-md border border-caution/60 bg-caution/10 p-3 text-[14px] leading-snug">
      <h3 className="text-[14px] font-semibold">{title}</h3>
      {children}
    </section>
  )
}

export function NotChecked({ quotes, onRemove }: { quotes: string[]; onRemove?: () => void }) {
  return (
    <ReviewCard title="We could not check this">
      {quotes.map((q) => (
        <p key={q} className="mt-2 break-words">
          “{q}”
        </p>
      ))}
      <p className="mt-2">
        {quotes.length ? 'BioScope has no check for this.' : 'BioScope could not use part of what you wrote.'} If it is
        new, sudden or severe, call emergency services now.
      </p>
      {onRemove && (
        <button type="button" className="chip mt-2.5" onClick={onRemove}>
          Remove this note
        </button>
      )}
    </ReviewCard>
  )
}

/** Shown while a text was understood but not where the problem is. */
function PlaceQuestion() {
  const unplaced = useStore((s) => s.unplaced)
  const regions = useStore((s) => s.graph?.regions)
  const select = useStore((s) => s.select)
  const dropHint = useStore((s) => s.dropPlaceHint)
  const signs = useUnplacedSigns()
  if (!unplaced) return null
  const { area, associated } = unplaced.parsed
  const inArea = regions?.filter((r) => r.area === area) ?? []
  const hint = regions?.find((r) => r.id === unplaced.hint)
  return (
    <>
      {signs.length > 0 && (
        <section
          role="alert"
          data-testid="unplaced-emergency"
          className="mt-3 rounded-md border border-alert bg-alert/20 p-3 text-[13px] leading-snug"
        >
          <h3 className="text-[14px] font-semibold">Get emergency help now</h3>
          {signs.map((s) => (
            <p key={s.id} className="mt-1.5">
              <strong className="font-medium">
                {associated.includes(s.id) ? s.label : `Possibly: ${s.label}`}.
              </strong>{' '}
              {s.guidance}
            </p>
          ))}
        </section>
      )}
      <ReviewCard title={inArea.length ? 'Which part of the leg?' : 'Where does it start?'}>
        {hint ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" className="chip chip--maybe" onClick={() => select(hint.id)}>
              {hint.name}
            </button>
            <button type="button" className="chip" onClick={dropHint}>
              Somewhere else
            </button>
          </div>
        ) : inArea.length ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {inArea.map((r) => (
              <button key={r.id} type="button" className="chip" onClick={() => select(r.id)}>
                {r.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="mt-2">Tap the body or pick a place from the list below.</p>
        )}
        <p className="mt-2.5 text-soft">
          {signs.length ? 'The rest has not been checked yet.' : 'Nothing has been checked yet.'} If you feel seriously
          unwell, call emergency services now.
        </p>
      </ReviewCard>
      {unplaced.parsed.incomplete && <NotChecked quotes={unplaced.parsed.not_covered} />}
    </>
  )
}

function RegionQuestions({ regionId }: { regionId: string }) {
  const entry = useEntry()
  const review = useStore((s) => s.reviews[regionId])
  const names = useStore((s) => s.graph?.associated_symptoms) ?? {}
  const regions = useStore((s) => s.graph?.regions)
  const patch = useStore((s) => s.patchEntry)
  const move = useStore((s) => s.moveTo)
  const dismiss = useStore((s) => s.dismissSuggestions)
  const removeNote = useStore((s) => s.removeNotCovered)
  const box = useRef<HTMLDivElement>(null)

  const open = openSuggestions(regionId, entry, review)
  const other = regions?.find((r) => r.id === open?.region_id)
  const choices = open
    ? [
        ...(other ? [{ id: other.id, label: `It starts in: ${other.name}`, pick: () => move(other.id) }] : []),
        ...open.sensations.map((id) => ({
          id,
          label: sensationLabel(id),
          pick: () => patch({ sensations: toggle(entry.sensations, id) }),
        })),
        ...open.associated.map((id) => ({
          id,
          label: names[id] ?? id,
          pick: () => patch({ associated: toggle(entry.associated, id) }),
        })),
        ...(open.side
          ? [
              {
                id: open.side,
                label: `Side: ${SIDES.find((s) => s.id === open.side)?.label}`,
                pick: () => patch({ side: open.side }),
              },
            ]
          : []),
        ...(open.onset
          ? [{ id: open.onset, label: `Start: ${onsetLabel(open.onset)}`, pick: () => patch({ onset: open.onset }) }]
          : []),
        ...(open.duration
          ? [
              {
                id: open.duration,
                label: `Lasted: ${durationLabel(open.duration)}`,
                pick: () => patch({ duration: open.duration }),
              },
            ]
          : []),
      ]
    : []

  // The pressed button disappears, so keep keyboard focus in this area.
  const act = (run: () => void) => () => {
    run()
    box.current?.focus()
  }

  return (
    <div ref={box} id="open-questions" tabIndex={-1} className="outline-none">
      {choices.length > 0 && (
        <ReviewCard title="Did you mean any of these?">
          <div className="mt-2.5 flex flex-wrap gap-2">
            {choices.map((c) => (
              <button key={c.id} type="button" className="chip chip--maybe" onClick={act(c.pick)}>
                + {c.label}
              </button>
            ))}
            <button type="button" className="chip" onClick={act(dismiss)}>
              None of these
            </button>
          </div>
        </ReviewCard>
      )}
      {review?.incomplete && <NotChecked quotes={review.notCovered} onRemove={act(removeNote)} />}
    </div>
  )
}

export function ReviewCards() {
  const selectedId = useStore((s) => s.selectedId)
  return selectedId ? <RegionQuestions key={selectedId} regionId={selectedId} /> : <PlaceQuestion />
}
