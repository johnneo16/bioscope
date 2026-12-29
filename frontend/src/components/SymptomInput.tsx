import { ArrowRight, LoaderCircle } from 'lucide-react'
import { type FormEvent, useLayoutEffect, useRef, useState } from 'react'
import { parseSymptoms } from '../lib/api'
import { durationLabel, onsetLabel, sensationLabel } from '../lib/labels'
import { placeName } from '../lib/sides'
import type { Sensation } from '../lib/types'
import { useStore } from '../store'
import { ReviewCards } from './ReviewCards'

const link = 'min-h-6 text-signal underline underline-offset-[3px] hover:text-ink'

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
  if (!parsed) return <p className={warn}>Could not reach the API. Your text is still here, so try again.</p>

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
      : 'No body region recognized. Name one, such as "chest" or "knee".'
  } else {
    text = found.length
      ? `Added to ${region}: ${found.join(', ')}.`
      : `Opened ${region}, but recognized no symptoms. Pick them below.`
  }
  if (parsed.negated.length && (region || unplaced)) text += ` Read as absent: ${parsed.negated.map(label).join(', ')}.`
  if (region && found.length) text += ' Check the selections below.'

  return (
    <>
      {parsed.ai_unavailable && (
        <p className={warn}>
          AI reading did not answer, so only keywords were matched. Some symptoms may be missing.
        </p>
      )}
      {text && <p className={found.length ? 'text-[#f0e6d2]' : warn}>{text.trim()}</p>}
    </>
  )
}

/** Free text in, standard tags out. The person sees exactly what was understood. */
export function SymptomInput() {
  const [text, setText] = useState('')
  const [asking, setAsking] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const request = useRef<AbortController | null>(null)
  const busy = useStore((s) => s.reading)
  const offered = useStore((s) => s.graph?.ai_reading ?? false)
  const agreed = useStore((s) => s.aiAgreed)
  const setAgreed = useStore((s) => s.setAiAgreed)
  const useAI = offered && agreed

  // Grow with the text, up to about six lines.
  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight + 2, 140)}px`
  }, [text])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!text.trim() || busy) return
    const { setReading, applyParsed, markUnread } = useStore.getState()
    const controller = new AbortController()
    request.current = controller
    setReading(true)
    try {
      const parsed = await parseSymptoms(text.trim(), useAI, controller.signal)
      if (!controller.signal.aborted) applyParsed(parsed)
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
      <label htmlFor="symptom-text" className="text-[13px] font-medium">
        Describe it in your own words
      </label>
      <div className="mt-2 flex gap-2">
        <textarea
          ref={field}
          id="symptom-text"
          rows={1}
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
          placeholder="Dull ache in my stomach after meals"
          className="block min-h-10 w-full min-w-0 resize-none rounded-md border border-hairline bg-ground/70 px-3 py-[7px] text-base text-ink placeholder:text-[#7c8a9c] lg:py-[9px] lg:text-[13px] lg:leading-5"
        />
        <button
          type="submit"
          disabled={!text.trim() || busy}
          aria-label="Read description"
          className="grid size-10 shrink-0 place-items-center rounded-md border border-hairline text-ink transition-colors hover:border-signal disabled:text-[#64748b] disabled:hover:border-hairline"
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
        </button>
      </div>

      <div aria-live="polite" className="space-y-2 text-[13px] leading-snug [&>p:first-child]:mt-2">
        {busy ? useAI && <p className="text-soft">Reading your text…</p> : <ReadNote />}
      </div>
      <ReviewCards />

      {offered && !asking && (
        <p className="mt-2.5 text-[13px] leading-snug text-soft">
          {agreed ? 'AI reading is on. ' : 'Reads keywords only. '}
          <button
            type="button"
            className={link}
            onClick={() => {
              if (!agreed) return setAsking(true)
              request.current?.abort()
              setAgreed(false)
            }}
          >
            {agreed ? 'Turn off' : 'Use AI to read full sentences'}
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
              Keep keywords only
            </button>
          </div>
        </section>
      )}
    </form>
  )
}
