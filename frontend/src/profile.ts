import { useMemo } from 'react'
import { create } from 'zustand'
import { messageFor, profileApi, ProfileFailure } from './lib/profileApi'
import type { Answers, HealthPoint, OpenedProfile, Profile, ProfileCatalog } from './lib/types'
import { useStore } from './store'

export type ProfileView = 'create' | 'unlock' | 'recover' | 'code' | 'steps' | 'home' | 'settings'

export const STEPS = [
  'About you',
  'Conditions',
  'Family',
  'Medicines and allergies',
  'Lifestyle',
  'Check and save',
] as const
export const REVIEW = STEPS.length - 1

const IDLE_MS = 15 * 60_000
const TOUCH_MS = 60_000
const SAVE_DELAY_MS = 500

interface State {
  /** Null while the profile is closed and the body check has the screen. */
  view: ProfileView | null
  catalog: ProfileCatalog | null
  profile: Profile | null
  /** Where "Next" returns to when one question is answered from the finished profile. */
  single: boolean
  /** Shown once, then dropped. */
  code: string | null
  saving: 'saved' | 'saving' | 'failed'
  notice: string | null

  open: () => Promise<void>
  close: () => void
  go: (view: ProfileView) => void
  /** Take over a profile that was just made, unlocked or recovered. */
  enter: (opened: OpenedProfile) => void
  codeSaved: () => void
  showCode: (code: string) => void
  toStep: (step: number, single?: boolean) => void
  answer: (patch: Partial<Answers>) => void
  finish: () => Promise<void>
  retry: () => void
  lock: (reason?: string) => Promise<void>
  forget: (notice: string) => void
}

/*
 * The token lives here and nowhere else: not in the store that tools can read,
 * not in the browser's storage. A reload therefore locks the profile.
 */
let token: string | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let running: Promise<void> | null = null
let dirty = false
/** Where the body check was before the profile covered it. */
let before: { selectedId: string | null; depth: number } | null = null

export const profileToken = () => token ?? ''

export const useProfile = create<State>((set, get) => {
  async function push(): Promise<void> {
    clearTimeout(timer)
    while (running) await running
    if (!dirty || !token) return
    const work = (async () => {
      const sent = get().profile
      const by = token
      if (!sent || !by) return
      dirty = false
      set({ saving: 'saving' })
      try {
        const { answers, step, done, revision } = sent
        const saved = await profileApi.save(by, { answers, step, done, revision })
        if (token !== by) return
        // Keep what was typed while the save was on its way.
        set((s) => ({
          profile: s.profile && (dirty ? { ...s.profile, revision: saved.revision, points: saved.points } : saved),
          saving: dirty ? 'saving' : 'saved',
        }))
      } catch (error) {
        if (token !== by) return
        const code = error instanceof ProfileFailure ? error.code : ''
        if (code === 'locked') return get().forget('Your profile was locked. The last change may not be saved.')
        if (code === 'changed_elsewhere') {
          try {
            const profile = await profileApi.get(by)
            if (token !== by) return
            dirty = false
            set({
              profile,
              saving: 'saved',
              notice: 'This profile was changed in another window. These are the newest answers.',
            })
            return
          } catch {
            // Falls through: the change stays on screen and can be tried again.
          }
        }
        dirty = true
        set({ saving: 'failed' })
      }
    })()
    running = work
    await work
    running = null
  }

  const change = (patch: (p: Profile) => Profile, wait = SAVE_DELAY_MS) => {
    if (!token || !get().profile) return
    set((s) => ({ profile: s.profile && patch(s.profile), saving: 'saving', notice: null }))
    dirty = true
    clearTimeout(timer)
    timer = setTimeout(async () => {
      await push()
      if (dirty && get().saving === 'saving') await push()
    }, wait)
  }

  const landing = (profile: Profile): ProfileView => (profile.done ? 'home' : 'steps')

  return {
    view: null,
    catalog: null,
    profile: null,
    single: false,
    code: null,
    saving: 'saved',
    notice: null,

    open: async () => {
      const { profile } = get()
      if (!before) {
        const { selectedId, depth } = useStore.getState()
        before = { selectedId, depth }
        useStore.getState().select(null)
        useStore.getState().setDepth(2)
        useStore.getState().setPreset('anterior')
      }
      set({ notice: null })
      if (profile) return set({ view: landing(profile) })
      try {
        const { any, catalog } = await profileApi.status()
        set({ catalog, view: any ? 'unlock' : 'create' })
      } catch (error) {
        set({ view: 'unlock', notice: messageFor(error) })
      }
    },

    close: () => {
      void push()
      set({ view: null, notice: null, single: false })
      if (!before) return
      const { selectedId, depth } = before
      before = null
      useStore.getState().setDepth(depth)
      if (selectedId) useStore.getState().select(selectedId)
      else useStore.getState().setPreset('anterior')
    },

    go: (view) => set({ view, notice: null, single: false }),

    enter: ({ token: fresh, profile, recovery_code }) => {
      token = fresh
      dirty = false
      set({
        profile,
        code: recovery_code,
        saving: 'saved',
        notice: null,
        single: false,
        view: recovery_code ? 'code' : landing(profile),
      })
      if (!get().catalog)
        void profileApi.status().then(
          ({ catalog }) => set({ catalog }),
          () => {},
        )
    },

    showCode: (code) => set({ code, view: 'code' }),

    codeSaved: () => {
      const { profile } = get()
      set({ code: null, view: profile ? landing(profile) : 'unlock' })
    },

    toStep: (step, single = false) => {
      set({ view: 'steps', single, notice: null })
      change((p) => ({ ...p, step }))
    },

    answer: (patch) => change((p) => ({ ...p, answers: { ...p.answers, ...patch } })),

    finish: async () => {
      change((p) => ({ ...p, done: true, step: REVIEW }))
      await push()
      if (get().profile && get().saving === 'saved') set({ view: 'home', single: false })
    },

    retry: () => {
      set({ saving: 'saving' })
      void push()
    },

    lock: async (reason) => {
      // Off the screen first. Saving and locking on the server may take a moment.
      const by = token
      set({ view: get().view && 'unlock', code: null })
      // A screen hands over half-entered items as it closes, so let it close first.
      await new Promise((done) => setTimeout(done))
      await push()
      // A failed save must not be thrown away without a word.
      const lost = dirty && token === by
      if (token === by) get().forget(lost ? 'Your last change could not be saved.' : (reason ?? 'Profile locked.'))
      if (by) await profileApi.lock(by).catch(() => {})
    },

    forget: (notice) => {
      token = null
      dirty = false
      clearTimeout(timer)
      set((s) => ({
        profile: null,
        code: null,
        saving: 'saved',
        single: false,
        view: s.view && 'unlock',
        notice,
      }))
    },
  }
})

/** Locks after 15 minutes without use, also when the Mac slept in between. */
export function watchIdle(): () => void {
  let used = Date.now()
  let told = Date.now()
  const check = () => {
    if (token && Date.now() - used >= IDLE_MS)
      void useProfile.getState().lock('Locked after 15 minutes without use.')
  }
  const use = () => {
    // Waking the Mac is also a first touch: check the time away before counting it as use.
    check()
    used = Date.now()
    if (!token || used - told < TOUCH_MS) return
    told = used
    profileApi.touch(token).catch((error: unknown) => {
      if (error instanceof ProfileFailure && error.code === 'locked' && token)
        useProfile.getState().forget('Locked after 15 minutes without use.')
    })
  }
  const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
  for (const e of events) window.addEventListener(e, use, { capture: true, passive: true })
  document.addEventListener('visibilitychange', check)
  const every = setInterval(check, 5_000)
  return () => {
    for (const e of events) window.removeEventListener(e, use, { capture: true })
    document.removeEventListener('visibilitychange', check)
    clearInterval(every)
  }
}

/** Whether a phone shows the body above the panel. A computer always does. */
export const showsBody = (view: ProfileView | null, step: number) =>
  view === 'create' || view === 'home' || (view === 'steps' && step === 1)

export interface LitPlace {
  id: string
  label: string
}

const NO_ONE: LitPlace[] = []

/** Organs that an answer belongs to, with the answers as their label. */
export function litPlaces(profile: Profile | null, catalog: ProfileCatalog | null): LitPlace[] {
  if (!profile || !catalog) return NO_ONE
  const places = new Map<string, string[]>()
  for (const c of catalog.conditions)
    if (c.body && c.body !== 'whole' && profile.answers.conditions.includes(c.id))
      places.set(c.body, [...(places.get(c.body) ?? []), c.label])
  return [...places].map(([id, labels]) => ({ id, label: labels.join(', ') }))
}

export function useLit(): LitPlace[] {
  const shown = useProfile((s) => s.view === 'steps' || s.view === 'home' || s.view === 'settings')
  const profile = useProfile((s) => s.profile)
  const catalog = useProfile((s) => s.catalog)
  return useMemo(() => (shown ? litPlaces(profile, catalog) : NO_ONE), [shown, profile, catalog])
}

/** Facts about the whole body, which are listed and never drawn on an organ. */
export function wholeBody(answers: Answers, catalog: ProfileCatalog | null): string[] {
  return catalog?.conditions.filter((c) => c.body === 'whole' && answers.conditions.includes(c.id)).map((c) => c.label) ?? []
}

export interface OpenQuestion {
  step: number
  text: string
}

export function openQuestions(a: Answers): OpenQuestion[] {
  const list: [boolean, number, string][] = [
    [a.birth_year === null, 0, 'What year were you born?'],
    [a.sex === null, 0, 'What sex was recorded at your birth?'],
    [a.pregnant === null && a.sex !== null && a.sex !== 'male', 0, 'Could you be pregnant?'],
    [a.height_cm === null, 0, 'How tall are you?'],
    [a.weight_kg === null, 0, 'What do you weigh?'],
    [!a.no_conditions && !a.conditions.length && !a.other_conditions.length, 1, 'Do you have any conditions?'],
    [!a.no_family && !a.family.length, 2, 'Do any conditions run in your family?'],
    [!a.no_medicines && !a.medicines.length, 3, 'Do you take any medicines?'],
    [a.blood_thinner === null, 3, 'Do you take a blood thinner?'],
    [!a.no_allergies && !a.allergies.length, 3, 'Do you have any allergies?'],
    [a.smoking === null, 4, 'Do you smoke?'],
    [a.alcohol === null, 4, 'How often do you drink alcohol?'],
    [a.active_days === null, 4, 'How active are you?'],
    [a.sleep === null, 4, 'How much do you sleep?'],
  ]
  return list.filter(([open]) => open).map(([, step, text]) => ({ step, text }))
}

/** What to change so that one health point goes away. The question then counts as not answered. */
export function without(a: Answers, point: HealthPoint): Partial<Answers> {
  const cut = point.id.indexOf(':')
  const field = (cut < 0 ? point.id : point.id.slice(0, cut)) as keyof Answers
  const item = point.id.slice(cut + 1)
  if (field === 'medicines')
    return { medicines: a.medicines.filter((m) => [m.name, m.dose].filter(Boolean).join(', ') !== item) }
  const value = a[field]
  if (Array.isArray(value)) return { [field]: (value as string[]).filter((x) => x !== item) }
  return { [field]: typeof value === 'boolean' ? false : null }
}
