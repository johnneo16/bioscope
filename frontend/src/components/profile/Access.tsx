import { type ReactNode, useState } from 'react'
import { messageFor, profileApi } from '../../lib/profileApi'
import { useProfile } from '../../profile'
import { Check, Field, Problem, useSubmit } from './parts'

const LENGTH = 12
const longEnough = (password: string) => [...password].length >= LENGTH

function Shell({
  title,
  intro,
  submit,
  children,
  action,
  below,
}: {
  title: string
  intro: ReactNode
  submit: (e: React.FormEvent) => void
  children: ReactNode
  action: ReactNode
  below: ReactNode
}) {
  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <div className="panel-scroll">
        <h1 className="panel-title">{title}</h1>
        <div className="mt-2 text-[14px] leading-snug text-soft">{intro}</div>
        {children}
      </div>
      <div className="panel-foot flex-col items-stretch! gap-3!">
        {action}
        <div className="flex flex-wrap justify-center gap-x-6">{below}</div>
      </div>
    </form>
  )
}

const Leave = () => (
  <button type="button" className="text-action" onClick={useProfile.getState().close}>
    Continue without a profile
  </button>
)

export function CreateProfile() {
  const { enter, go } = useProfile.getState()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [adult, setAdult] = useState(false)
  const { busy, error, setError, submit } = useSubmit(async () => {
    if (!name.trim()) return setError('Type a name for the profile.')
    if (!longEnough(password)) return setError(`Use a password of at least ${LENGTH} characters.`)
    if (!adult) return setError('Profiles are for people aged 18 or over. Tick the box if that is you.')
    enter(await profileApi.create(name, password))
  }, messageFor)
  return (
    <Shell
      title="Keep a health profile on this Mac"
      intro="About three minutes. Your answers are encrypted and never sent online."
      submit={submit}
      action={
        <button type="submit" className="main-action" disabled={busy}>
          {busy ? 'Creating profile' : 'Create profile'}
        </button>
      }
      below={
        <>
          <button type="button" className="text-action" onClick={() => go('unlock')}>
            I have a profile
          </button>
          <Leave />
        </>
      }
    >
      <Field label="Name" autoComplete="off" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <Field
        label="Password"
        secret
        autoComplete="new-password"
        maxLength={200}
        hint={`At least ${LENGTH} characters`}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <div className="mt-3">
        <Check label="I am 18 or over" checked={adult} onChange={setAdult} />
      </div>
      <Problem>{error}</Problem>
    </Shell>
  )
}

export function UnlockProfile() {
  const { enter, go } = useProfile.getState()
  const notice = useProfile((s) => s.notice)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, setError, submit } = useSubmit(async () => {
    if (!name.trim() || !password) return setError('Type your name and password.')
    enter(await profileApi.unlock(name, password))
  }, messageFor)
  return (
    <Shell
      title="Unlock your profile"
      intro={notice ?? 'Your profile stays on this Mac.'}
      submit={submit}
      action={
        <button type="submit" className="main-action" disabled={busy}>
          {busy ? 'Unlocking' : 'Unlock'}
        </button>
      }
      below={
        <>
          <button type="button" className="text-action" onClick={() => go('create')}>
            Make a new profile
          </button>
          <Leave />
        </>
      }
    >
      <Field label="Name" autoComplete="off" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <Field
        label="Password"
        secret
        autoComplete="current-password"
        maxLength={200}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <Problem>{error}</Problem>
      <button type="button" className="text-action mt-2" onClick={() => go('recover')}>
        Use my recovery code
      </button>
    </Shell>
  )
}

export function RecoverProfile() {
  const { enter, go } = useProfile.getState()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, setError, submit } = useSubmit(async () => {
    if (!name.trim() || !code.trim()) return setError('Type your name and recovery code.')
    if (!longEnough(password)) return setError(`Use a new password of at least ${LENGTH} characters.`)
    enter(await profileApi.recover(name, code, password))
  }, messageFor)
  return (
    <Shell
      title="Use your recovery code"
      intro="Choose a new password. You also get a new code, and the old one stops working."
      submit={submit}
      action={
        <button type="submit" className="main-action" disabled={busy}>
          {busy ? 'Opening profile' : 'Set new password'}
        </button>
      }
      below={
        <button type="button" className="text-action" onClick={() => go('unlock')}>
          Back
        </button>
      }
    >
      <Field label="Name" autoComplete="off" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <Field
        label="Recovery code"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={60}
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <Field
        label="New password"
        secret
        autoComplete="new-password"
        maxLength={200}
        hint={`At least ${LENGTH} characters`}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <Problem>{error}</Problem>
    </Shell>
  )
}

export function RecoveryCode() {
  const code = useProfile((s) => s.code) ?? ''
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const groups = code.split(' ')
  return (
    <Shell
      title="Save your recovery code"
      intro="It opens your profile if you forget your password. It is shown only once."
      submit={(e) => {
        e.preventDefault()
        useProfile.getState().codeSaved()
      }}
      action={
        <button type="submit" className="main-action" disabled={!saved}>
          Continue
        </button>
      }
      below={null}
    >
      <p className="mt-6 rounded-md border border-hairline bg-ground px-4 py-4 text-center text-[22px] leading-9 font-medium tracking-[1px] select-all">
        {[0, 2, 4].map((i) => (
          <span key={i} className="block">
            {groups.slice(i, i + 2).join(' ')}{' '}
          </span>
        ))}
      </p>
      <div className="mt-2 text-center">
        <button
          type="button"
          className="text-action"
          onClick={() =>
            navigator.clipboard.writeText(code).then(
              () => setCopied('Copied. Paste it somewhere safe.'),
              () => setCopied('Could not copy. Write it down.'),
            )
          }
        >
          Copy code
        </button>
        <p role="status" className="text-[13px] text-soft">
          {copied}
        </p>
      </div>
      <h2 className="mt-6 text-[15px] font-semibold text-caution">There is no other way in</h2>
      <p className="mt-1 text-[14px] leading-snug text-soft">
        Without the password or this code, nobody can open your profile.
      </p>
      <div className="mt-4">
        <Check label="I have saved this code" checked={saved} onChange={setSaved} />
      </div>
    </Shell>
  )
}
