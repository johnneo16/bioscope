import { ArrowRight, LoaderCircle } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { parseSymptoms } from '../lib/api'
import { durationLabel, onsetLabel, sensationLabel } from '../lib/labels'
import { useStore } from '../store'

/** Free text in, standard tags out. The person sees exactly what was understood. */
export function SymptomInput() {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ region: string | null; tone: 'ok' | 'warn'; lines: string[] } | null>(null)
  const applyParsed = useStore((s) => s.applyParsed)
  const names = useStore((s) => s.graph?.associated_symptoms)
  const selectedId = useStore((s) => s.selectedId)
  const regions = useStore((s) => s.graph?.regions)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true)
    setNote(null)
    try {
      const parsed = await parseSymptoms(text.trim())
      const label = (id: string) =>
        names?.[id] ?? sensationLabel(id as Parameters<typeof sensationLabel>[0])
      const found = [
        ...parsed.sensations.map(label),
        ...parsed.associated.map(label),
        onsetLabel(parsed.onset),
        durationLabel(parsed.duration),
      ].filter((x) => x !== null)

      const target = applyParsed(parsed)
      if (!target) {
        setNote({ region: null, tone: 'warn', lines: ['No body region recognized. Name one, such as "chest" or "neck".'] })
      } else {
        const region = regions?.find((r) => r.id === target)?.name
        setNote({
          region: target,
          tone: found.length ? 'ok' : 'warn',
          lines: [
            found.length
              ? `Added to ${region}: ${found.join(', ')}.`
              : `Opened ${region}, but recognized no symptoms. Pick them below.`,
            ...(parsed.negated.length ? [`Read as absent: ${parsed.negated.map(label).join(', ')}.`] : []),
            ...(found.length ? ['Check the selections below.'] : []),
          ],
        })
      }
    } catch {
      setNote({ region: selectedId, tone: 'warn', lines: ['Could not reach the API. Your text is still here, so try again.'] })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="symptom-text" className="text-[13px] font-medium">
        Describe it in your own words
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="symptom-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={2000}
          autoComplete="off"
          placeholder="Dull ache in my stomach after meals"
          className="min-h-10 w-full min-w-0 rounded-[9px] border border-hairline bg-ground/70 px-3 text-base text-ink placeholder:text-[#7c8a9c] lg:text-[13px]"
        />
        <button
          type="submit"
          disabled={!text.trim() || busy}
          aria-label="Read description"
          className="grid size-10 shrink-0 place-items-center rounded-[9px] border border-hairline text-ink transition-colors hover:border-signal disabled:text-[#64748b] disabled:hover:border-hairline"
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
        </button>
      </div>
      <div aria-live="polite">
        {note && note.region === selectedId && (
          <p className={`mt-2 text-[13px] leading-snug ${note.tone === 'ok' ? 'text-[#bae6fd]' : 'text-[#fcd34d]'}`}>
            {note.lines.join(' ')}
          </p>
        )}
      </div>
    </form>
  )
}
