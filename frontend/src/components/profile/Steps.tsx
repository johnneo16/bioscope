import { useEffect, useRef, useState } from 'react'
import type { Answers } from '../../lib/types'
import { REVIEW, STEPS, useProfile } from '../../profile'
import { toggle } from '../../store'
import { OpenQuestions, Points } from './Points'
import { Check, Choice, Field, NumberField, Problem, RemoveButton, Row } from './parts'

type StepProps = { a: Answers; answer: (patch: Partial<Answers>) => void }

const YES_NO: ['yes' | 'no' | 'unsure', string][] = [
  ['yes', 'Yes'],
  ['no', 'No'],
  ['unsure', 'Not sure'],
]

function About({ a, answer }: StepProps) {
  const year = new Date().getFullYear()
  return (
    <>
      <p className="panel-intro">Age, sex and size change which health checks a doctor may offer.</p>
      <NumberField
        label="Year of birth"
        value={a.birth_year}
        min={year - 120}
        max={year - 18}
        problem="Type a four-digit year. Profiles are for people aged 18 or over."
        onChange={(n) => answer({ birth_year: n !== null && Number.isInteger(n) ? n : null })}
      />
      <Choice
        question="Sex recorded at birth"
        options={[
          ['female', 'Female'],
          ['male', 'Male'],
          ['intersex', 'Intersex'],
        ]}
        value={a.sex}
        onChange={(sex) => answer({ sex, ...(sex === 'male' && { pregnant: null }) })}
      />
      {a.sex !== null && a.sex !== 'male' && (
        <Choice
          question="Could you be pregnant?"
          options={YES_NO}
          value={a.pregnant}
          onChange={(pregnant) => answer({ pregnant })}
        />
      )}
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label="Height, cm"
          value={a.height_cm}
          min={50}
          max={260}
          problem="Type 50 to 260 cm."
          onChange={(height_cm) => answer({ height_cm })}
        />
        <NumberField
          label="Weight, kg"
          value={a.weight_kg}
          min={20}
          max={400}
          problem="Type 20 to 400 kg."
          onChange={(weight_kg) => answer({ weight_kg })}
        />
      </div>
    </>
  )
}

function Conditions({ a, answer }: StepProps) {
  const catalog = useProfile((s) => s.catalog)
  const [query, setQuery] = useState('')
  const all = catalog?.conditions ?? []
  const wanted = query.trim().toLowerCase()
  const shown = all.filter((c) => c.common || a.conditions.includes(c.id))
  const found = wanted
    ? all.filter((c) => !shown.includes(c) && c.label.toLowerCase().includes(wanted)).slice(0, 6)
    : []
  const own = query.trim().slice(0, 80)
  const known = [...all.map((c) => c.label), ...a.other_conditions].some((l) => l.toLowerCase() === wanted)
  const add = (patch: Partial<Answers>) => {
    answer({ ...patch, no_conditions: false })
    setQuery('')
  }
  return (
    <>
      <p className="panel-intro">
        Tick all that apply. Anything you leave blank is saved as “not answered”.
      </p>
      <div className="mt-3">
        {shown.map((c) => (
          <Check
            key={c.id}
            label={c.label}
            checked={a.conditions.includes(c.id)}
            onChange={() => answer({ conditions: toggle(a.conditions, c.id), no_conditions: false })}
          />
        ))}
        {a.other_conditions.map((text) => (
          <Check
            key={text}
            label={text}
            checked
            onChange={() => answer({ other_conditions: a.other_conditions.filter((x) => x !== text) })}
          />
        ))}
      </div>
      <Field
        label="Search or add another"
        className="mt-5"
        autoComplete="off"
        maxLength={80}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          if (found.length === 1) add({ conditions: [...a.conditions, found[0].id] })
        }}
      />
      {wanted && (
        <div className="mt-1">
          {found.map((c) => (
            <Check key={c.id} label={c.label} checked={false} onChange={() => add({ conditions: [...a.conditions, c.id] })} />
          ))}
          {!known && (
            <button
              type="button"
              className="text-action"
              onClick={() => add({ other_conditions: [...a.other_conditions, own] })}
            >
              Add “{own}”
            </button>
          )}
        </div>
      )}
      <div className="mt-3">
        <Check
          label="None of these"
          checked={a.no_conditions}
          onChange={(none) =>
            answer(none ? { no_conditions: true, conditions: [], other_conditions: [] } : { no_conditions: false })
          }
        />
      </div>
    </>
  )
}

function Family({ a, answer }: StepProps) {
  const family = useProfile((s) => s.catalog?.family) ?? []
  return (
    <>
      <p className="panel-intro">
        Count parents, brothers, sisters and children. Some conditions run in families, so doctors ask.
      </p>
      <div className="mt-3">
        {family.map((c) => (
          <Check
            key={c.id}
            label={c.label}
            checked={a.family.includes(c.id)}
            onChange={() => answer({ family: toggle(a.family, c.id), no_family: false })}
          />
        ))}
        <Check
          label="None of these"
          checked={a.no_family}
          onChange={(none) => answer(none ? { no_family: true, family: [] } : { no_family: false })}
        />
      </div>
    </>
  )
}

function Medicines({ a, answer }: StepProps) {
  const [name, setName] = useState('')
  const [dose, setDose] = useState('')
  const [allergy, setAllergy] = useState('')
  const addMedicine = () => {
    if (!name.trim()) return
    const same = a.medicines.some((m) => m.name === name.trim() && m.dose === dose.trim())
    if (!same) answer({ medicines: [...a.medicines, { name: name.trim(), dose: dose.trim() }], no_medicines: false })
    setName('')
    setDose('')
  }
  const addAllergy = () => {
    if (!allergy.trim()) return
    if (!a.allergies.includes(allergy.trim())) answer({ allergies: [...a.allergies, allergy.trim()], no_allergies: false })
    setAllergy('')
  }
  const onEnter = (run: () => void) => (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    run()
  }
  // Leaving the screen with a typed medicine must not lose it.
  const pending = useRef(() => {})
  pending.current = () => {
    addMedicine()
    addAllergy()
  }
  useEffect(() => () => pending.current(), [])
  return (
    <>
      <p className="panel-intro">
        For you and your doctor. BioScope does not check doses, or whether medicines go together.
      </p>
      <h3 className="mt-6 text-[15px] font-semibold">Medicines</h3>
      {a.medicines.map((m) => (
        <Row
          key={`${m.name}/${m.dose}`}
          action={
            <RemoveButton what={m.name} onClick={() => answer({ medicines: a.medicines.filter((x) => x !== m) })} />
          }
        >
          {[m.name, m.dose].filter(Boolean).join(', ')}
        </Row>
      ))}
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <Field
          label="Name"
          className="mt-3"
          autoComplete="off"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onEnter(addMedicine)}
        />
        <Field
          label="Dose"
          className="mt-3"
          autoComplete="off"
          maxLength={80}
          value={dose}
          onChange={(e) => setDose(e.target.value)}
          onKeyDown={onEnter(addMedicine)}
        />
      </div>
      <button type="button" className="text-action" disabled={!name.trim()} onClick={addMedicine}>
        Add medicine
      </button>
      {!a.medicines.length && (
        <Check
          label="I take no medicines"
          checked={a.no_medicines}
          onChange={(no_medicines) => answer({ no_medicines })}
        />
      )}
      <Choice
        question="Do you take a blood thinner?"
        hint="It matters after a fall and before an operation."
        options={YES_NO}
        value={a.blood_thinner}
        onChange={(blood_thinner) => answer({ blood_thinner })}
      />
      <h3 className="mt-8 text-[15px] font-semibold">Allergies</h3>
      {a.allergies.map((x) => (
        <Row
          key={x}
          action={<RemoveButton what={x} onClick={() => answer({ allergies: a.allergies.filter((y) => y !== x) })} />}
        >
          {x}
        </Row>
      ))}
      <Field
        label="Allergic to"
        className="mt-3"
        autoComplete="off"
        maxLength={80}
        value={allergy}
        onChange={(e) => setAllergy(e.target.value)}
        onKeyDown={onEnter(addAllergy)}
      />
      <button type="button" className="text-action" disabled={!allergy.trim()} onClick={addAllergy}>
        Add allergy
      </button>
      {!a.allergies.length && (
        <Check
          label="I have no allergies"
          checked={a.no_allergies}
          onChange={(no_allergies) => answer({ no_allergies })}
        />
      )}
    </>
  )
}

function Lifestyle({ a, answer }: StepProps) {
  return (
    <>
      <p className="panel-intro">Doctors often ask about these. There are no wrong answers.</p>
      <Choice
        question="Do you smoke?"
        options={[
          ['no', 'No'],
          ['past', 'I used to'],
          ['yes', 'Yes'],
        ]}
        value={a.smoking}
        onChange={(smoking) => answer({ smoking })}
      />
      <Choice
        question="Alcohol in a usual week"
        options={[
          ['none', 'None'],
          ['some', 'Some days'],
          ['most', 'Most days'],
        ]}
        value={a.alcohol}
        onChange={(alcohol) => answer({ alcohol })}
      />
      <Choice
        question="Days a week you are active for 30 minutes"
        options={[
          ['0', '0'],
          ['1-2', '1–2'],
          ['3-4', '3–4'],
          ['5-7', '5–7'],
        ]}
        value={a.active_days}
        onChange={(active_days) => answer({ active_days })}
      />
      <Choice
        question="Usual sleep"
        options={[
          ['under_6', 'Under 6 h'],
          ['6_to_8', '6–8 h'],
          ['over_8', 'Over 8 h'],
        ]}
        value={a.sleep}
        onChange={(sleep) => answer({ sleep })}
      />
    </>
  )
}

function Review() {
  return (
    <>
      <p className="panel-intro">Correct anything that is wrong. Everything can be changed later.</p>
      <Points />
      <OpenQuestions />
    </>
  )
}

const TITLES = [
  'About you',
  'Has a doctor told you that you have any of these?',
  'Has anyone in your close family had any of these?',
  'Medicines and allergies',
  'Lifestyle',
  'Check your answers',
]
const SCREENS = [About, Conditions, Family, Medicines, Lifestyle, Review]

export function Steps() {
  const profile = useProfile((s) => s.profile)
  const single = useProfile((s) => s.single)
  const saving = useProfile((s) => s.saving)
  const notice = useProfile((s) => s.notice)
  const { toStep, answer, finish, go, retry } = useProfile.getState()
  const scroll = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const step = profile?.step ?? 0
  const first = useRef(true)

  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
    // Moves screen readers to the new question, without a visible ring.
    if (!first.current) heading.current?.focus()
    first.current = false
  }, [step])

  if (!profile) return null
  const Screen = SCREENS[step]
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Health profile questions">
      <div ref={scroll} className="panel-scroll">
        {!single && step < REVIEW && (
          <p className="mb-1.5 text-[13px] text-soft tabular-nums lg:hidden">
            {step + 1} of {REVIEW}
          </p>
        )}
        <h1 ref={heading} tabIndex={-1} className="panel-title outline-none!">
          {TITLES[step]}
        </h1>
        {notice && (
          <p role="status" className="mt-3 text-[13px] text-caution">
            {notice}
          </p>
        )}
        {/* The revision of another window replaces the fields, so they must be built again. */}
        <Screen key={`${step}/${notice}`} a={profile.answers} answer={answer} />
      </div>
      {saving === 'failed' && (
        <div className="px-5 lg:px-7">
          <Problem>
            Your last change is not saved.{' '}
            <button type="button" className="font-semibold underline" onClick={retry}>
              Try again
            </button>
          </Problem>
        </div>
      )}
      <div className="panel-foot">
        {single ? (
          <button type="button" className="main-action w-full" onClick={() => (profile.done ? go('home') : toStep(REVIEW))}>
            Done
          </button>
        ) : (
          <>
            {step > 0 && (
              <button type="button" className="text-action" onClick={() => toStep(step - 1)}>
                Back
              </button>
            )}
            {step < REVIEW && (
              <button type="button" className="text-action" onClick={() => toStep(step + 1)}>
                Skip for now
              </button>
            )}
            <button
              type="button"
              className="main-action ml-auto"
              onClick={() => (step === REVIEW ? void finish() : toStep(step + 1))}
            >
              {step === REVIEW ? 'Save profile' : step === REVIEW - 1 ? 'Check answers' : 'Next'}
            </button>
          </>
        )}
      </div>
    </section>
  )
}

export function StepList() {
  const step = useProfile((s) => s.profile?.step ?? 0)
  const { toStep } = useProfile.getState()
  return (
    <ol className="mt-6 hidden lg:block" aria-label="Steps">
      {STEPS.map((name, i) => (
        <li key={name}>
          <button
            type="button"
            aria-current={i === step ? 'step' : undefined}
            onClick={() => toStep(i)}
            className={`step-link ${i < step ? 'step-link--past' : ''}`}
          >
            {name}
          </button>
        </li>
      ))}
    </ol>
  )
}
