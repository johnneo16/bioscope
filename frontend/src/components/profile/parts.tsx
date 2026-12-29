import { X } from 'lucide-react'
import { type FormEvent, type ReactNode, useId, useState } from 'react'
import { messageFor } from '../../lib/profileApi'

export function Check({
  label,
  checked,
  onChange,
}: {
  label: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="check-row">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

/** A single choice in one row. Choosing the same answer again clears it. */
export function Choice<T extends string>({
  question,
  hint,
  options,
  value,
  onChange,
}: {
  question: string
  hint?: string
  options: [T, string][]
  value: T | null
  onChange: (value: T | null) => void
}) {
  const id = useId()
  return (
    <div className="mt-6">
      <h3 id={id} className="text-[14px] font-medium">
        {question}
      </h3>
      <div role="group" aria-labelledby={id} className="segmented segmented--tall mt-2">
        {options.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(value === key ? null : key)}>
            {label}
          </button>
        ))}
      </div>
      {hint && <p className="mt-2 text-[13px] text-soft">{hint}</p>}
    </div>
  )
}

export function Field({
  label,
  hint,
  error,
  secret,
  className = 'mt-6',
  ...input
}: {
  label: string
  hint?: string
  error?: string | null
  secret?: boolean
  className?: string
} & React.ComponentProps<'input'>) {
  const id = useId()
  const [shown, setShown] = useState(false)
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-[14px] font-medium">
        {label}
      </label>
      <div className="relative mt-2">
        <input
          {...input}
          id={id}
          type={secret && !shown ? 'password' : (input.type ?? 'text')}
          className={`field ${secret ? 'pr-16' : ''}`}
          aria-invalid={!!error}
          aria-describedby={hint || error ? `${id}-hint` : undefined}
        />
        {secret && (
          <button
            type="button"
            aria-pressed={shown}
            aria-label="Show password"
            onClick={() => setShown(!shown)}
            className="absolute inset-y-0 right-0 px-3 text-[13px] text-signal hover:text-ink"
          >
            {shown ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      {(hint || error) && (
        <p id={`${id}-hint`} className={`mt-2 text-[13px] ${error ? 'text-caution' : 'text-soft'}`}>
          {error || hint}
        </p>
      )}
    </div>
  )
}

/** A number that is saved only while it is in range, so half-typed values stay on the page. */
export function NumberField({
  value,
  min,
  max,
  onChange,
  problem,
  ...rest
}: {
  label: string
  value: number | null
  min: number
  max: number
  onChange: (value: number | null) => void
  problem: string
  className?: string
}) {
  const [text, setText] = useState(value === null ? '' : String(value))
  const number = Number(text.replace(',', '.'))
  const valid = text.trim() !== '' && number >= min && number <= max
  const [left, setLeft] = useState(false)
  return (
    <Field
      {...rest}
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onBlur={() => setLeft(true)}
      onChange={(e) => {
        const next = e.target.value
        const n = Number(next.replace(',', '.'))
        setText(next)
        setLeft(false)
        onChange(next.trim() !== '' && n >= min && n <= max ? n : null)
      }}
      error={left && text.trim() !== '' && !valid ? problem : null}
    />
  )
}

export function Row({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="line-row">
      <span className="min-w-0 break-words">{children}</span>
      {action && <span className="ml-auto shrink-0">{action}</span>}
    </div>
  )
}

export function RemoveButton({ what, onClick }: { what: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Remove ${what}`}
      onClick={onClick}
      className="-mr-2 grid size-10 place-items-center text-soft hover:text-ink"
    >
      <X className="size-4" aria-hidden />
    </button>
  )
}

/** Runs one request at a time and shows why it failed. */
export function useSubmit(work: () => Promise<void>, message: (error: unknown) => string) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (failure) {
      setError(message(failure))
    }
    setBusy(false)
  }
  return { busy, error, setError, submit }
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-4 text-[13px] leading-snug text-caution empty:hidden">
      {children}
    </p>
  )
}

/** One screen of the profile panel: a part that scrolls and a row of actions that stays. */
export function Screen({ label, foot, children }: { label: string; foot: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={label}>
      <div className="panel-scroll">{children}</div>
      <div className="panel-foot">{foot}</div>
    </section>
  )
}

/** Removing something from the history cannot be undone, so it takes two steps. */
export function RemoveEntry({
  children,
  text,
  what,
  question,
  run,
}: {
  children?: ReactNode
  /** A button with words, for one entry on its own screen. In a list it is a cross. */
  text?: string
  what: string
  question: string
  run: () => Promise<unknown>
}) {
  const [asked, setAsked] = useState(false)
  const { busy, error, submit } = useSubmit(async () => {
    await run()
  }, messageFor)
  const ask = () => setAsked(true)
  const answer = (
    <span className="flex items-center gap-5">
      <button type="button" autoFocus disabled={busy} className="text-action text-caution!" onClick={() => void submit()}>
        {text ? 'Delete' : 'Remove'}
      </button>
      <button type="button" className="text-action" onClick={() => setAsked(false)}>
        Keep
      </button>
    </span>
  )
  if (text && !asked)
    return (
      <button type="button" className="text-action text-caution!" onClick={ask}>
        {text}
      </button>
    )
  return (
    <>
      <Row action={asked ? answer : <RemoveButton what={what} onClick={ask} />}>{asked ? question : children}</Row>
      <Problem>{error}</Problem>
    </>
  )
}
