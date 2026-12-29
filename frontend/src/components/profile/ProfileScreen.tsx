import { hasMenu, openQuestions, PLACES, type ProfileView, showsBody, useProfile, wholeBody } from '../../profile'
import { CreateProfile, RecoverProfile, RecoveryCode, UnlockProfile } from './Access'
import { ProfileHome, ProfilePoints, ProfileSettings } from './Home'
import { Measurements } from './Measurements'
import { Medicines } from './Medicines'
import { Reports } from './Reports'
import { StepList, Steps } from './Steps'
import { Symptoms } from './Symptoms'

const PANELS: Record<ProfileView, () => React.ReactNode> = {
  create: CreateProfile,
  unlock: UnlockProfile,
  recover: RecoverProfile,
  code: RecoveryCode,
  steps: Steps,
  home: ProfileHome,
  points: ProfilePoints,
  settings: ProfileSettings,
  symptoms: Symptoms,
  measurements: Measurements,
  medicines: Medicines,
  reports: Reports,
}

const FACTS = [
  ['family', 'In the family'],
  ['medicines', 'Medicines'],
  ['allergies', 'Allergies'],
] as const

function Menu({ view, className }: { view: ProfileView; className: string }) {
  const { go } = useProfile.getState()
  return (
    <nav aria-label="Your profile" className={`profile-menu ${className}`}>
      {PLACES.map((p) => (
        <button key={p.view} type="button" aria-label={p.label} aria-current={p.view === view ? 'page' : undefined} onClick={() => go(p.view)}>
          <span className="lg:hidden">{p.short}</span>
          <span className="hidden lg:inline">{p.label}</span>
        </button>
      ))}
    </nav>
  )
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
      <div className="min-h-0 max-w-full min-w-0 lg:overflow-y-auto">
        <p className="truncate text-[15px] font-semibold lg:text-[16px]">
          {profile && view !== 'code' ? profile.name : 'BioScope 3D'}
        </p>
        {profile && hasMenu(view, profile) && (
          <p className="mt-1 hidden text-[14px] text-soft lg:block">
            {[
              age !== null && `Turns ${age} this year`,
              open === 0 ? 'All questions answered' : `${open} ${open === 1 ? 'question' : 'questions'} left`,
            ]
              .filter(Boolean)
              .join('. ')}
          </p>
        )}
        {hasMenu(view, profile) && <Menu view={view} className="max-lg:hidden" />}
        {view === 'steps' && <StepList />}
        {whole.length > 0 && (view === 'steps' || view === 'home') && (
          <div className="mt-8 hidden lg:block">
            <h2 className="text-[15px] font-semibold">Affects the whole body</h2>
            {whole.map((label) => (
              <p key={label} className="mt-1 text-[14px] text-soft">
                {label}
              </p>
            ))}
          </div>
        )}
        {profile && view === 'home' && (
          <div className="hidden lg:block">
            {FACTS.map(([group, title]) => {
              const points = profile.points.filter((p) => p.group === group && !/^(no_|blood_thinner)/.test(p.id))
              return points.length ? (
                <div key={group} className="mt-6">
                  <h2 className="text-[15px] font-semibold">{title}</h2>
                  {points.map((p) => (
                    <p key={p.id} className="mt-1 text-[14px] break-words text-soft">
                      {p.label}
                    </p>
                  ))}
                </div>
              ) : null
            })}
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
  const menu = useProfile((s) => hasMenu(s.view, s.profile))
  return (
    <div className="profile-screen" data-body={body || undefined}>
      <Side view={view} />
      {menu && <Menu view={view} className="lg:hidden" />}
      <main className="profile-panel">
        <Panel key={view} />
      </main>
    </div>
  )
}
