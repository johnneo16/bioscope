import { ChevronDown, ChevronUp, ClipboardList, RefreshCw } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { Region } from '../lib/types'
import { useRelated } from '../profile'
import { type Step, useEntry, useHold, useSelectedRegion, useStore } from '../store'
import { ProfileNotes } from './profile/FromProfile'
import { ResultView, UrgentSoFar } from './ResultView'
import { CheckStep, FeelStep, MoreStep, SignsStep, WhenStep } from './Steps'
import { SymptomInput } from './SymptomInput'

function ErrorNotice({ children, onRetry }: { children: ReactNode; onRetry: () => void }) {
  return (
    <div role="alert" className="mb-4 rounded-md border border-caution/60 bg-caution/10 p-3 text-[14px] leading-snug">
      <p>{children}</p>
      <button type="button" onClick={onRetry} className="chip mt-2.5 inline-flex min-h-10 items-center gap-2">
        <RefreshCw className="size-3.5" aria-hidden /> Try again
      </button>
    </div>
  )
}

/** Places by body area, one area open at a time. */
function RegionList() {
  const regions = useStore((s) => s.graph?.regions)
  const areas = useStore((s) => s.graph?.areas)
  const select = useStore((s) => s.select)
  const hover = useStore((s) => s.hover)
  const [open, setOpen] = useState<string | null>(null)
  return (
    <div className="mt-6">
      <h3 className="text-[14px] font-medium">Or tap where it is on the body, or pick it here</h3>
      <div className="mt-1">
        {areas?.map((area) => {
          const places = regions?.filter((r) => r.area === area.id) ?? []
          const shown = open === area.id
          return (
            <section key={area.id} className="border-b border-hairline">
              <h4>
                <button
                  type="button"
                  aria-expanded={shown}
                  aria-controls={`area-${area.id}`}
                  onClick={() => setOpen(shown ? null : area.id)}
                  className={`flex min-h-12 w-full items-center justify-between gap-3 text-left text-[15px] ${shown ? 'font-semibold' : ''}`}
                >
                  {area.name}
                  <ChevronDown className={`size-4 text-soft ${shown ? 'rotate-180' : ''}`} aria-hidden />
                </button>
              </h4>
              <ul id={`area-${area.id}`} hidden={!shown} className="pb-2">
                {places.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => select(r.id)}
                      onPointerEnter={(e) => e.pointerType === 'mouse' && hover(r.id)}
                      onPointerLeave={() => hover(null)}
                      className="min-h-11 w-full rounded-md px-3 py-2 text-left hover:bg-signal/10"
                    >
                      <span className="block text-[15px]">{r.name}</span>
                      <span className="block text-[13px] text-soft">{r.subtitle}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function StepView({ step, region }: { step: Exclude<Step, 'result'>; region: Region }) {
  if (step === 'check') return <CheckStep region={region} />
  if (step === 'signs') return <SignsStep />
  if (step === 'feel') return <FeelStep region={region} />
  if (step === 'more') return <MoreStep region={region} />
  return <WhenStep />
}

function Progress() {
  const steps = useStore((s) => s.steps)
  const step = useStore((s) => s.step)
  const editing = useStore((s) => s.editing)
  const questions = steps.filter((s) => s !== 'result')
  const at = questions.indexOf(step as (typeof questions)[number])
  if (editing || at < 0) return null
  return (
    <div className="mb-5">
      <p className="text-[13px] text-soft tabular-nums">
        Question {at + 1} of {questions.length}
      </p>
      <div className="mt-2 flex gap-1.5" aria-hidden>
        {questions.map((q, i) => (
          <span key={q} className={`h-[3px] flex-1 rounded-full ${i <= at ? 'bg-signal' : 'bg-hairline'}`} />
        ))}
      </div>
    </div>
  )
}

const DOUBLE_CLICK_MS = 500

function Foot({ region }: { region: Region }) {
  const step = useStore((s) => s.step)
  const steps = useStore((s) => s.steps)
  const editing = useStore((s) => s.editing)
  const status = useStore((s) => s.analysisStatus)
  const reading = useStore((s) => s.reading)
  const { next, back, startOver, setBriefOpen } = useStore.getState()
  const last = useRef(0)
  // Many people double-click. The second click must not answer a question nobody has seen.
  const once = (go: () => void) => (e: { timeStamp: number }) => {
    const again = e.timeStamp - last.current < DOUBLE_CLICK_MS
    last.current = e.timeStamp
    if (!again) go()
  }
  const entry = useEntry()
  const hold = useHold()

  if (step === 'result')
    return (
      <footer className="panel-foot justify-between">
        <button type="button" className="text-action" onClick={once(startOver)}>
          Start over
        </button>
        <button
          type="button"
          className="main-action inline-flex items-center gap-2"
          disabled={status !== 'ready' || reading || !!hold}
          onClick={once(() => setBriefOpen(true))}
        >
          <ClipboardList className="size-4" aria-hidden /> Note for my doctor
        </button>
      </footer>
    )
  const needsSide = region.paired && !entry.side && (step === 'feel' || step === 'check')
  const final = steps.indexOf(step) === steps.length - 2
  return (
    <footer className="panel-foot justify-between">
      <button type="button" className="text-action" onClick={once(back)}>
        Back
      </button>
      <button type="button" className="main-action" disabled={needsSide || reading} onClick={once(next)}>
        {needsSide
          ? 'Choose a side'
          : editing
            ? 'Done'
            : step === 'signs'
              ? 'None of these'
              : step === 'check'
                ? 'Yes, continue'
                : final
                  ? 'See what to do'
                  : 'Continue'}
      </button>
    </footer>
  )
}

export function InspectorPanel() {
  const status = useStore((s) => s.status)
  const loadGraph = useStore((s) => s.loadGraph)
  const region = useSelectedRegion()
  const analysis = useStore((s) => s.analysis)
  const analysisStatus = useStore((s) => s.analysisStatus)
  const runAnalysis = useStore((s) => s.runAnalysis)
  const step = useStore((s) => s.step)
  const related = useRelated(region)
  const level = analysis?.triage.level
  const [collapsed, setCollapsed] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const view = region ? `${region.id}/${step}` : 'where'
  const shown = useRef(view)

  // Each question starts at its top, and a screen reader starts with it too.
  useEffect(() => {
    if (shown.current === view) return
    shown.current = view
    setCollapsed(false)
    scroller.current?.scrollTo({ top: 0 })
    scroller.current?.focus({ preventScroll: true })
  }, [view])

  return (
    <aside
      aria-label="Symptom check"
      className="glass pointer-events-auto flex min-h-0 flex-col overflow-hidden lg:absolute lg:top-4 lg:right-4 lg:bottom-4 lg:h-auto lg:max-h-none lg:w-[368px]"
      style={{ maxHeight: collapsed ? undefined : 'var(--sheet)' }}
    >
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        className="flex min-h-10 w-full shrink-0 items-center justify-center gap-1.5 text-[12px] text-soft lg:hidden"
      >
        {collapsed ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        {collapsed ? 'Show the question' : 'See the whole body'}
      </button>

      <div
        ref={scroller}
        tabIndex={-1}
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none ${collapsed ? 'max-lg:hidden' : ''}`}
      >
        {!region ? (
          <div className="px-4 pt-1 pb-4 lg:px-6 lg:pt-6">
            <h2 className="panel-title">What is bothering you?</h2>
            <p className="panel-intro">
              Answer a few short questions and see what to do next. In an emergency, call emergency services instead.
            </p>
            {status === 'error' && (
              <div className="mt-4">
                <ErrorNotice onRetry={() => void loadGraph()}>
                  BioScope’s own server is not running, so nothing can be checked. The 3D body still works.
                </ErrorNotice>
              </div>
            )}
            {status === 'loading' && <p className="mt-4 text-[14px] text-soft">Loading…</p>}
            {status === 'ready' && (
              <div className="mt-5">
                <SymptomInput first />
                <RegionList />
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="px-4 pt-1 lg:px-6 lg:pt-6">
              {step !== 'result' && <Progress />}
              {analysisStatus === 'error' && (
                <ErrorNotice onRetry={runAnalysis}>
                  Your answers could not be checked. If you feel seriously unwell, call emergency services now.
                </ErrorNotice>
              )}
              {step !== 'result' && analysis && level === 'urgent' && <UrgentSoFar analysis={analysis} />}
            </div>
            {/* It may be more urgent than the result, so it comes first. */}
            {level !== 'emergency' && <ProfileNotes related={related} />}
            {step === 'result' ? (
              analysis ? (
                <ResultView region={region} analysis={analysis} related={related} />
              ) : (
                analysisStatus === 'loading' && <p className="px-4 pb-6 text-[14px] text-soft lg:px-6">Checking your answers…</p>
              )
            ) : (
              <div key={view} className="px-4 pb-6 lg:px-6">
                <StepView step={step} region={region} />
              </div>
            )}
          </>
        )}
        <p className="border-t border-hairline px-4 py-3 text-[12px] leading-snug text-soft lg:px-6">
          For education only. This is not a medical diagnosis. Anatomy adapted from{' '}
          <a className="underline hover:text-ink" href="/anatomy/ATTRIBUTION.md" target="_blank" rel="noreferrer">
            BodyParts3D (CC BY 4.0) and Z-Anatomy (CC BY-SA 4.0)
          </a>
          .
        </p>
      </div>
      {region && !collapsed && <Foot region={region} />}
    </aside>
  )
}
