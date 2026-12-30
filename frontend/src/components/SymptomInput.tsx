import { LoaderCircle } from 'lucide-react'
import { type FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { parseSymptoms } from '../lib/api'
import { durationLabel, onsetLabel, sensationLabel } from '../lib/labels'
import { placeName } from '../lib/sides'
import type { Sensation } from '../lib/types'
import { useStore } from '../store'
import { ReviewCards } from './ReviewCards'

const link = 'min-h-6 text-signal underline underline-offset-[3px] hover:text-ink'

/** Only listed words were compared, because the model did not answer or the person did not wait. */
export const SlowNote = () => (
  <p className="text-[13px] leading-snug text-[#fcd34d]">
    Only common words were matched this time. Please check that nothing is missing.
  </p>
)

/** What the last text was read as, in words. */
function ReadNote() {
  const last = useStore((s) => s.lastRead)
  const selectedId = useStore((s) => s.selectedId)
  const names = useStore((s) => s.graph?.associated_symptoms)
  const regions = useStore((s) => s.graph?.regions)
  const unplaced = useStore((s) => s.unplaced)
  if (!last || last.region !== selectedId) return null

  const warn = 'text-[#fcd34d]'
  const { parsed } = last
  if (!parsed) return <p className={warn}>Your text could not be read. It is still here, so please try again.</p>

  const label = (id: string) => names?.[id] ?? sensationLabel(id as Sensation)
  const found = [
    ...parsed.sensations.map(label),
    ...parsed.associated.map(label),
    onsetLabel(parsed.onset),
    durationLabel(parsed.duration),
  ].filter((x) => x !== null)
  const place = regions?.find((r) => r.id === last.region)
  const region = place && placeName(place, parsed.side)

  let text: string
  if (!region) {
    text = unplaced
      ? found.length
        ? `Understood: ${found.join(', ')}.`
        : ''
      : 'We could not tell which part of the body you mean. Name it, such as “chest” or “knee”, or pick it below.'
  } else {
    text = found.length
      ? `Added to ${region}: ${found.join(', ')}.`
      : 'We did not recognise a symptom in that. Please pick it from the list.'
  }
  if (parsed.negated.length && (region || unplaced)) text += ` You do not have: ${parsed.negated.map(label).join(', ')}.`

  return (
    <>
      {parsed.ai_unavailable && <SlowNote />}
      {text && <p className={found.length ? 'text-[#f0e6d2]' : warn}>{text.trim()}</p>}
    </>
  )
}

/** Free text in, standard tags out. The person sees exactly what was understood. */
export function SymptomInput({ first }: { first: boolean }) {
  const [more, setMore] = useState('')
  const typed = useStore((s) => s.text)
  const text = first ? typed : more
  const setText = first ? useStore.getState().setText : setMore
  const onDevice = useStore((s) => s.graph?.device_reading ?? false)
  const [slow, setSlow] = useState(false)
  const feedback = useRef<HTMLDivElement>(null)
  const [asking, setAsking] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const request = useRef<AbortController | null>(null)
  const busy = useStore((s) => s.reading)
  const offered = useStore((s) => s.graph?.ai_reading ?? false)
  const agreed = useStore((s) => s.aiAgreed)
  const setAgreed = useStore((s) => s.setAiAgreed)
  const useAI = offered && agreed

  useEffect(() => {
    if (!busy) return setSlow(false)
    const timer = setTimeout(() => setSlow(true), 3000)
    return () => clearTimeout(timer)
  }, [busy])

  // Grow with the text, up to about six lines.
  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(Math.max(el.scrollHeight + 2, first ? 88 : 44), 180)}px`
  }, [text, first])

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!busy) void read(false)
  }

  /** `quick` skips the model, for a person who does not want to wait. */
  async function read(quick: boolean) {
    if (!text.trim()) return
    request.current?.abort()
    const { setReading, applyParsed, markUnread } = useStore.getState()
    const controller = new AbortController()
    request.current = controller
    setReading(true)
    try {
      const parsed = await parseSymptoms(text.trim(), useAI, controller.signal, quick)
      if (controller.signal.aborted) return
      applyParsed(parsed)
      if (!first) setMore('')
      // Still on this page, so there is something to answer below the box.
      if (first) requestAnimationFrame(() => feedback.current?.scrollIntoView({ block: 'start' }))
    } catch {
      if (!controller.signal.aborted) markUnread()
    } finally {
      if (request.current === controller) setReading(false)
    }
  }

  function answer(yes: boolean) {
    setAgreed(yes)
    setAsking(false)
    field.current?.focus()
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="symptom-text" className="text-[14px] font-medium">
        {first ? 'Say it in your own words' : 'Something not on the list?'}
      </label>
      <textarea
        ref={field}
        id="symptom-text"
        rows={first ? 3 : 1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          }
        }}
        maxLength={2000}
        autoComplete="off"
        enterKeyHint="go"
        placeholder={first ? 'For example: my knee hurts since I fell yesterday' : 'Type it here'}
        className="field mt-2 block resize-none py-2.5 leading-snug placeholder:text-[#8b8f96]"
      />
      <button
        type="submit"
        disabled={!text.trim() || busy}
        className={first ? 'main-action mt-3 flex w-full items-center justify-center gap-2' : 'chip mt-2 min-h-10'}
      >
        {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
        {busy ? 'Reading your words' : first ? 'Continue' : 'Add'}
      </button>

      <div ref={feedback} aria-live="polite" className="space-y-2 text-[13px] leading-snug [&>p:first-child]:mt-2">
        {busy ? (
          slow && (
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-soft">This can take a few more seconds.</p>
              {(onDevice || useAI) && (
                <button type="button" className="text-action shrink-0" onClick={() => void read(true)}>
                  Don’t wait
                </button>
              )}
            </div>
          )
        ) : (
          <ReadNote />
        )}
      </div>
      <ReviewCards />

      {onDevice && !agreed && first && (
        <p className="mt-2.5 text-[13px] leading-snug text-soft">
          Read on this Mac by Apple’s AI. Your words are not sent anywhere or saved.
        </p>
      )}
      {offered && !asking && (
        <p className="mt-2.5 text-[13px] leading-snug text-soft">
          {agreed ? 'Online AI reading is on. ' : ''}
          <button
            type="button"
            className={link}
            onClick={() => {
              if (!agreed) return setAsking(true)
              request.current?.abort()
              setAgreed(false)
            }}
          >
            {agreed ? 'Turn off' : 'Use an online AI to read full sentences'}
          </button>
        </p>
      )}
      {offered && asking && (
        <section
          aria-labelledby="ai-notice"
          className="mt-3 space-y-2 rounded-md border border-hairline p-3 text-[13px] leading-snug"
        >
          <h3 id="ai-notice" className="text-[14px] font-semibold">
            Send your text to an AI service?
          </h3>
          <p>
            What you type here will go to Anthropic, the company behind the Claude AI, to pick out your symptoms.
          </p>
          <p>
            Anthropic may keep it for up to 30 days, or up to 2 years if its safety checks flag it. BioScope does not
            save it.
          </p>
          <p>Leave out names and contact details.</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => answer(true)}
              className="min-h-[34px] rounded-md bg-signal px-3 text-[13px] font-medium text-[#15120c] hover:bg-[#ffffff]"
            >
              Agree and use AI
            </button>
            <button type="button" onClick={() => answer(false)} className="chip">
              No, keep it here
            </button>
          </div>
        </section>
      )}
    </form>
  )
}
