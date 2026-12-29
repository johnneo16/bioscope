import { useState } from 'react'
import { messageFor, profileApi } from '../../lib/profileApi'
import type { Profile } from '../../lib/types'
import { profileToken, useProfile } from '../../profile'
import { Points } from './Points'
import { Field, Problem, useSubmit } from './parts'

export function ProfileHome() {
  const saving = useProfile((s) => s.saving)
  const { close, retry } = useProfile.getState()
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Health profile">
      <div className="panel-scroll">
        <h1 className="panel-title">Your health points</h1>
        <p className="panel-intro">Each answer is one point, with the day you gave it.</p>
        <Points />
      </div>
      <div className="panel-foot flex-col items-stretch!">
        {saving === 'failed' && (
          <Problem>
            Your last change is not saved.{' '}
            <button type="button" className="font-semibold underline" onClick={retry}>
              Try again
            </button>
          </Problem>
        )}
        <button type="button" className="main-action" onClick={close}>
          Check a symptom
        </button>
      </div>
    </section>
  )
}

function download(profile: Profile) {
  const { name, answers, points } = profile
  const file = new Blob(
    [JSON.stringify({ app: 'BioScope 3D', exported: new Date().toISOString(), name, points, answers }, null, 2)],
    { type: 'application/json' },
  )
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = `bioscope-profile-${new Date().toISOString().slice(0, 10)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

function WithPassword({
  action,
  busyLabel,
  run,
  danger,
}: {
  action: string
  busyLabel: string
  run: (password: string) => Promise<void>
  danger?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const { busy, error, setError, submit } = useSubmit(async () => {
    if (!password) return setError('Type your password.')
    await run(password)
  }, messageFor)
  if (!open)
    return (
      <button type="button" className={`text-action ${danger ? 'text-caution!' : ''}`} onClick={() => setOpen(true)}>
        {action}
      </button>
    )
  return (
    <form onSubmit={submit} noValidate>
      <Field
        label="Your password"
        className="mt-3"
        secret
        autoFocus
        autoComplete="current-password"
        maxLength={200}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <Problem>{error}</Problem>
      <div className="mt-3 flex items-center gap-5">
        <button type="submit" disabled={busy} className={danger ? 'danger-action' : 'main-action'}>
          {busy ? busyLabel : action}
        </button>
        <button type="button" className="text-action" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  )
}

export function ProfileSettings() {
  const profile = useProfile((s) => s.profile)
  const { go, showCode, forget } = useProfile.getState()
  if (!profile) return null
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Profile settings">
      <div className="panel-scroll">
        <h1 className="panel-title">Settings</h1>

        <h2 className="mt-6 text-[15px] font-semibold">Export</h2>
        <p className="mt-1 text-[14px] leading-snug text-soft">
          Saves your answers as a file. The file is not encrypted, so anyone who opens it can read it.
        </p>
        <button type="button" className="text-action" onClick={() => download(profile)}>
          Export profile
        </button>

        <h2 className="mt-6 text-[15px] font-semibold">Recovery code</h2>
        <p className="mt-1 text-[14px] leading-snug text-soft">
          If you lost your code, make a new one. The old one stops working.
        </p>
        <WithPassword
          action="Make a new code"
          busyLabel="Making a code"
          run={async (password) => showCode((await profileApi.newCode(profileToken(), password)).recovery_code)}
        />

        <h2 className="mt-6 text-[15px] font-semibold">Delete</h2>
        <p className="mt-1 text-[14px] leading-snug text-soft">
          Deletes this profile and all its answers from this Mac. It cannot be undone. Backups made by other
          programs, such as Time Machine, can still hold the encrypted file.
        </p>
        <WithPassword
          danger
          action="Delete profile"
          busyLabel="Deleting"
          run={async (password) => {
            await profileApi.remove(profileToken(), password)
            forget('Your profile was deleted.')
          }}
        />
      </div>
      <div className="panel-foot">
        <button type="button" className="text-action" onClick={() => go(profile.done ? 'home' : 'steps')}>
          Back to profile
        </button>
      </div>
    </section>
  )
}
