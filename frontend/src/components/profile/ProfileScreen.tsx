import { openQuestions, type ProfileView, showsBody, useProfile, wholeBody } from '../../profile'
import { CreateProfile, RecoverProfile, RecoveryCode, UnlockProfile } from './Access'
import { ProfileHome, ProfileSettings } from './Home'
import { StepList, Steps } from './Steps'

const PANELS: Record<ProfileView, () => React.ReactNode> = {
  create: CreateProfile,
  unlock: UnlockProfile,
  recover: RecoverProfile,
  code: RecoveryCode,
  steps: Steps,
  home: ProfileHome,
  settings: ProfileSettings,
}

function Side({ view }: { view: ProfileView }) {
  const profile = useProfile((s) => s.profile)
  const catalog = useProfile((s) => s.catalog)
  const { lock, go, close } = useProfile.getState()
  const whole = profile ? wholeBody(profile.answers, catalog) : []
  const age = profile?.answers.birth_year ? new Date().getFullYear() - profile.answers.birth_year : null
  const open = profile ? openQuestions(profile.answers).length : 0
  return (
    <div className="profile-side">
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold lg:text-[16px]">
          {profile && view !== 'code' ? profile.name : 'BioScope 3D'}
        </p>
        {profile && (view === 'home' || view === 'settings') && (
          <p className="mt-1 hidden text-[14px] text-soft lg:block">
            {[
              age !== null && `Turns ${age} this year`,
              open === 0 ? 'All questions answered' : `${open} ${open === 1 ? 'question' : 'questions'} left`,
            ]
              .filter(Boolean)
              .join('. ')}
          </p>
        )}
        {view === 'steps' && <StepList />}
        {whole.length > 0 && view !== 'code' && (
          <div className="mt-8 hidden lg:block">
            <h2 className="text-[15px] font-semibold">Affects the whole body</h2>
            {whole.map((label) => (
              <p key={label} className="mt-1 text-[14px] text-soft">
                {label}
              </p>
            ))}
          </div>
        )}
      </div>
      {profile && view !== 'code' && (
        <div className="flex shrink-0 gap-5">
          {view !== 'settings' && (
            <button type="button" className="text-action" onClick={() => go('settings')}>
              Settings
            </button>
          )}
          <button type="button" className="text-action" onClick={() => void lock()}>
            Lock
          </button>
          <button type="button" className="text-action" onClick={close}>
            Close
          </button>
        </div>
      )}
    </div>
  )
}

export function ProfileScreen({ view }: { view: ProfileView }) {
  const Panel = PANELS[view]
  // On a phone the body is shown only where it helps, so questions keep their room.
  const body = useProfile((s) => showsBody(s.view, s.profile?.step ?? 0))
  return (
    <div className="profile-screen" data-body={body || undefined}>
      <Side view={view} />
      <main className="profile-panel">
        <Panel key={view} />
      </main>
    </div>
  )
}
