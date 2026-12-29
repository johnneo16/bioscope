import { useState } from 'react'
import { messageFor, profileApi } from '../../lib/profileApi'
import { saveCopy } from '../../lib/reports'
import type { Profile } from '../../lib/types'
import { isoDay } from '../../lib/tracking'
import { profileToken, useProfile } from '../../profile'
import { OpenQuestions, Points } from './Points'
import { Field, Problem, Row, useSubmit } from './parts'
import { TopicItem } from './TopicItem'

/** Typed conditions that look like one from the list. Only the person can say. */
function UnclearConditions({ profile }: { profile: Profile }) {
  const { answer } = useProfile.getState()
  const { conditions, other_conditions } = profile.answers
  if (!profile.unclear.length) return null
  return (
    <section className="mt-8">
      <h2 className="text-[15px] font-semibold">Is this the same?</h2>
      <p className="mt-1 text-[13px] text-soft">If you leave it, no topics are shown for it.</p>
      {profile.unclear.map(({ text, id, label }) => (
        <Row
          key={text}
          action={
            <button
              type="button"
              className="text-action"
              aria-label={`Yes, “${text}” is ${label}`}
              onClick={() =>
                answer({
                  conditions: [...new Set([...conditions, id])],
                  other_conditions: other_conditions.filter((other) => other !== text),
                })
              }
            >
              Yes
            </button>
          }
        >
          “{text}” and {label}
        </Row>
      ))}
    </section>
  )
}

export function ProfileHome() {
  const saving = useProfile((s) => s.saving)
  const profile = useProfile((s) => s.profile)
  const { close, retry } = useProfile.getState()
  if (!profile) return null
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Health profile">
      <div className="panel-scroll">
        <h1 className="panel-title">Worth raising with a doctor</h1>
        <p className="panel-intro">Based on your answers. This is not a diagnosis.</p>
        <div className="mt-3" aria-live="polite">
          {saving === 'saved' ? (
            profile.topics.map((topic) => <TopicItem key={topic.id} topic={topic} />)
          ) : (
            // Topics belong to saved answers, so older ones are not left on screen.
            <p className="mt-3 text-[14px] text-soft">
              {saving === 'failed' ? 'Topics appear once your last change is saved.' : 'Updating'}
            </p>
          )}
          {saving === 'saved' && !profile.topics.length && (
            <p className="mt-3 text-[14px] leading-snug">
              No topic matches your answers so far. That does not mean nothing needs checking.
            </p>
          )}
        </div>
        <UnclearConditions profile={profile} />
        <OpenQuestions />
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

export function ProfilePoints() {
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Your health points">
      <div className="panel-scroll">
        <h1 className="panel-title">Your health points</h1>
        <p className="panel-intro">Each answer is one point, with the day you gave it.</p>
        <Points />
        <OpenQuestions />
      </div>
    </section>
  )
}

function download(profile: Profile) {
  const { name, answers, points, tracking, reports } = profile
  const file = new Blob(
    [JSON.stringify({ app: 'BioScope 3D', exported: new Date().toISOString(), name, points, answers, tracking, reports }, null, 2)],
    { type: 'application/json' },
  )
  saveCopy(file, `bioscope-profile-${isoDay()}.json`)
}

/** All stored files in one zip, for a person who wants to leave or to keep a backup. */
function SaveFiles({ count }: { count: number }) {
  const { busy, error, submit } = useSubmit(async () => {
    const zip = await profileApi.allReports(profileToken())
    // It may have been locked while the files were read.
    if (useProfile.getState().profile) saveCopy(new Blob([zip], { type: 'application/zip' }), `bioscope-files-${isoDay()}.zip`)
  }, messageFor)
  return (
    <>
      <button type="button" className="text-action" disabled={busy} onClick={() => void submit()}>
        {busy ? 'Preparing files' : count === 1 ? 'Save a copy of your file' : `Save copies of all ${count} files`}
      </button>
      <Problem>{error}</Problem>
    </>
  )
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
          Saves your answers and your history as a file. Reports are saved separately. Exported files are not encrypted, so
          anyone who opens them can read them.
        </p>
        <div className="flex flex-col items-start">
          <button type="button" className="text-action" onClick={() => download(profile)}>
            Export profile
          </button>
          {profile.reports.length > 0 && <SaveFiles count={profile.reports.length} />}
        </div>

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
          Deletes this profile, its answers, history and files from this Mac. It cannot be undone. Backups made by other
          programs, such as Time Machine, can still hold the encrypted files.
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
