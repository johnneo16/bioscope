import { useCallback, useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { messageFor, profileApi, ProfileFailure } from './lib/profileApi'
import { reportChoices } from './lib/reports'
import { type TrackingChoice, trackingChoices } from './lib/tracking'
import type { Answers, HealthPoint, OpenedProfile, Profile, ProfileCatalog, Region, Side, Topic } from './lib/types'
import { unconfirmedFor, useEntry, useStore } from './store'

export type ProfileView = 'create' | 'unlock' | 'recover' | 'code' | 'steps' | 'home' | 'points' | 'settings' | 'symptoms' | 'measurements' | 'medicines' | 'reports'

/** The menu of a finished profile. The short names are for phones. */
export const PLACES: { view: ProfileView; label: string; short: string }[] = [
  { view: 'home', label: 'Worth raising', short: 'Topics' },
  { view: 'symptoms', label: 'Symptoms', short: 'Symptoms' },
  { view: 'measurements', label: 'Measurements', short: 'Readings' },
  { view: 'medicines', label: 'Medicines', short: 'Medicines' },
  { view: 'reports', label: 'Reports and files', short: 'Files' },
  { view: 'points', label: 'All answers', short: 'Answers' },
]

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
  /** Points the person ticked for the doctor's brief. Nothing goes in without a tick. */
  inBrief: string[]
  /** The check on screen, if it was saved, so that a correction replaces it. */
  savedCheck: { id: string; region: string; key: string } | null
  /** The place for which the person chose not to save. */
  notNow: string | null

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
  setInBrief: (ids: string[]) => void
  /** One change to the history. It fails with a message and never half-way. */
  track: (send: (token: string) => Promise<Profile>, medicines?: boolean) => Promise<Profile>
  saveCheck: (region: string, key: string) => Promise<void>
  skipCheck: (region: string) => void
  checkAgain: (region: string) => void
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
          profile: s.profile && (dirty ? { ...saved, answers: s.profile.answers, step: s.profile.step, done: s.profile.done } : saved),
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
    inBrief: [],
    savedCheck: null,
    notNow: null,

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
        inBrief: [],
        savedCheck: null,
        notNow: null,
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

    setInBrief: (inBrief) => set({ inBrief }),

    track: async (send, medicines = false) => {
      // Answers go first: a medicine change builds on them.
      await push()
      while (running) await running
      const by = token
      if (!by) throw new ProfileFailure('locked')
      if (dirty) throw new ProfileFailure('unsaved')
      const work = (async () => {
        try {
          const saved = await send(by)
          if (token === by)
            set((s) => ({
              // Keep what was typed meanwhile, but not an older list of medicines.
              profile:
                s.profile && dirty
                  ? {
                      ...saved,
                      step: s.profile.step,
                      done: s.profile.done,
                      answers: {
                        ...s.profile.answers,
                        ...(medicines && {
                          medicines: saved.answers.medicines,
                          no_medicines: saved.answers.no_medicines,
                        }),
                      },
                    }
                  : saved,
            }))
          return saved
        } catch (error) {
          const code = error instanceof ProfileFailure ? error.code : ''
          if (token === by && code === 'locked') get().forget('Your profile was locked. The last change is not saved.')
          if (token === by && code === 'gone') {
            const profile = await profileApi.get(by).catch(() => null)
            if (profile && token === by && !dirty) set({ profile })
          }
          throw error
        }
      })()
      running = work.then(
        () => {},
        () => {},
      )
      try {
        return await work
      } finally {
        running = null
      }
    },

    saveCheck: async (region, key) => {
      const entry = useStore.getState().entries[region]
      if (!entry) return
      const { savedCheck } = get()
      const replaces = savedCheck?.region === region ? savedCheck.id : null
      const open = unconfirmedFor(region)
      const saved = await get().track((by) => profileApi.addCheck(by, region, entry, open, replaces))
      if (get().profile) set({ savedCheck: { id: saved.tracking.checks.at(-1)!.id, region, key } })
    },

    skipCheck: (notNow) => set({ notNow }),

    checkAgain: (selectedId) => {
      useStore.setState({ flowFor: null })
      before = { selectedId, depth: useStore.getState().depth }
      set({ savedCheck: null, notNow: null })
      get().close()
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
        inBrief: [],
        savedCheck: null,
        notNow: null,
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
  view === 'create' || view === 'home' || view === 'symptoms' || (view === 'steps' && step === 1)

/** How the profile covers the screen: not at all, without its menu, or with it. */
export function useProfileLayout(): false | 'plain' | 'menu' {
  return useProfile((s) => (s.view === null ? false : hasMenu(s.view, s.profile) ? 'menu' : 'plain'))
}

export const hasMenu = (view: ProfileView | null, profile: Profile | null) =>
  !!profile?.done && (view === 'settings' || PLACES.some((p) => p.view === view))

export interface LitPlace {
  id: string
  /** Answers that belong here. Without them the place is named, with its saved checks. */
  label?: string
  checks?: number
  side?: Side | null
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

const MOST_LIT = 5

/** Places with saved checks, the latest first. More than a few labels would hide the body. */
export function checkedPlaces(profile: Profile | null): LitPlace[] {
  const places = new Map<string, LitPlace & { checks: number }>()
  for (const { region_id, side } of profile?.tracking.checks.toReversed() ?? []) {
    const known = places.get(region_id)
    if (!known) places.set(region_id, { id: region_id, checks: 1, side })
    else places.set(region_id, { ...known, checks: known.checks + 1, side: known.side === side ? side : known.side && side ? 'both' : null })
  }
  return [...places.values()].slice(0, MOST_LIT)
}

export function useLit(): LitPlace[] {
  const symptoms = useProfile((s) => s.view === 'symptoms')
  const shown = useProfile((s) => s.view === 'steps' || s.view === 'home' || s.view === 'points' || s.view === 'settings')
  const profile = useProfile((s) => s.profile)
  const catalog = useProfile((s) => s.catalog)
  return useMemo(
    () => (symptoms ? checkedPlaces(profile) : shown ? litPlaces(profile, catalog) : NO_ONE),
    [symptoms, shown, profile, catalog],
  )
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

/** What a doctor would want to know. Family and lifestyle stay in the profile. */
export const forBrief = (profile: Profile | null): HealthPoint[] =>
  profile?.points.filter(
    (p) =>
      (p.group === 'conditions' && p.id !== 'no_conditions') ||
      p.group === 'allergies' ||
      (p.group === 'medicines' && p.id !== 'no_medicines' && !(p.id === 'blood_thinner' && profile.answers.blood_thinner === 'no')) ||
      (p.id === 'pregnant' && profile.answers.pregnant !== 'no'),
  ) ?? []

export interface Related {
  /** Null while it is not known for exactly what is on screen. */
  topics: Topic[] | null
  failed: boolean
  retry: () => void
}

/** Topics that link the open profile to the symptom on screen. */
export function useRelated(region: Region | null | undefined): Related {
  const { sensations, associated } = useEntry()
  const revision = useProfile((s) => s.profile?.revision)
  const [tries, setTries] = useState(0)
  const [found, setFound] = useState<{ key: string; topics: Topic[] | null }>({ key: '', topics: null })
  const id = region?.id
  const key = JSON.stringify([id, sensations, associated, revision, tries])

  useEffect(() => {
    const by = token
    if (!id || revision === undefined || !by) return
    let current = true
    profileApi.related(by, id, { sensations, associated }).then(
      ({ topics }) => current && setFound({ key, topics }),
      (error: unknown) => {
        if (!current) return
        if (error instanceof ProfileFailure && error.code === 'locked' && token === by)
          return useProfile.getState().forget('Your profile was locked.')
        setFound({ key, topics: null })
      },
    )
    return () => {
      current = false
    }
    // `key` stands for everything that is sent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const known = found.key === key && revision !== undefined
  return {
    topics: known ? found.topics : null,
    failed: known && found.topics === null,
    retry: useCallback(() => setTries((n) => n + 1), []),
  }
}

/** What the person kept over time that may go into the brief. */
export function useTrackingChoices(region: string): TrackingChoice[] {
  const tracking = useProfile((s) => s.profile?.tracking)
  const reports = useProfile((s) => s.profile?.reports)
  const catalog = useProfile((s) => s.catalog)
  const check = useProfile((s) => (s.savedCheck?.region === region ? s.savedCheck.id : undefined))
  const graph = useStore((s) => s.graph)
  return useMemo(
    () =>
      tracking && reports
        ? [...trackingChoices(tracking, graph, catalog, { region, check }), ...reportChoices(reports, catalog)]
        : [],
    [tracking, reports, graph, catalog, region, check],
  )
}
