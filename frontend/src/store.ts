import { useMemo } from 'react'
import { create } from 'zustand'
import { analyze, fetchRegions } from './lib/api'
import { LAYERS } from './lib/labels'
import {
  askedAI,
  EMPTY_REVIEW,
  foundNothing,
  type Hold,
  holdReason,
  mergeReview,
  NO_SUGGESTION,
  openSuggestions,
  type Review,
  union,
} from './lib/review'
import { type Face, facesOf } from './lib/sides'
import type { Analysis, Entry, ParseResponse, Region, RegionsResponse, Sensation, Side, Suggested } from './lib/types'

export type Preset = 'anterior' | 'posterior' | 'thorax'
export type View = { kind: 'preset'; id: Preset } | { kind: 'region'; id: string }

export const EMPTY_ENTRY: Entry = { sensations: [], associated: [], onset: null, duration: null, side: null }

/** One question per screen. Without a place, the page asks for the place. */
export type Step = 'check' | 'signs' | 'feel' | 'more' | 'when' | 'result'

/** The questions for one check. What a text already answered is not asked again. */
function stepsFor(region: Region, entry: Entry, typed: boolean): Step[] {
  const felt = typed && entry.sensations.length > 0 && (!region.paired || entry.side !== null)
  const timed = typed && entry.onset !== null && entry.duration !== null
  return [
    ...(typed ? (['check'] as const) : []),
    'signs',
    ...(felt ? [] : (['feel'] as const)),
    'more',
    ...(timed ? [] : (['when'] as const)),
    'result',
  ]
}

interface State {
  status: 'loading' | 'ready' | 'error'
  graph: RegionsResponse | null
  /** 0 = skin … 3 = neural. Continuous, so the scrubber can rest between layers. */
  depth: number
  view: View
  /** Bumped on every request so that choosing the same view twice recentres it. */
  viewNonce: number
  selectedId: string | null
  hoveredId: string | null
  /** Which copy the pointer is on. Null when the region is hovered in the list. */
  hoveredSide: Face['side']
  /** Symptoms are kept per region, so a stray click never wipes what was entered. */
  entries: Record<string, Entry>
  /** What typed text left open, per region: suggestions and parts nothing could check. */
  reviews: Record<string, Review>
  /** A text whose place on the body is unknown. The next region chosen receives it. */
  unplaced: { parsed: ParseResponse; hint: string | null } | null
  /** The last text and where it went. `parsed` is null when the request failed. */
  lastRead: { region: string | null; parsed: ParseResponse | null } | null
  /** A text is being read, so the result on screen does not include it yet. */
  reading: boolean
  /** In memory only: a reload, or the next person, is asked again. */
  aiAgreed: boolean
  analysis: Analysis | null
  analysisStatus: 'idle' | 'loading' | 'ready' | 'error'
  bodyStatus: 'loading' | 'ready' | 'error'
  /** The questions of the check for `flowFor`, and the one on screen. */
  steps: Step[]
  step: Step
  flowFor: string | null
  /** One answer is being changed from the result. */
  editing: boolean
  /** The question an emergency cut short. It is asked after all if the emergency is taken back. */
  resume: Step | null
  /** What the person typed. In memory only. */
  text: string
  briefOpen: boolean
  /** Lower edge of the emergency banner in CSS pixels, or 0. The body is framed below it. */
  bannerBottom: number
  /** Set by the canvas: returns a still of the current 3D view. */
  capture: (() => string | null) | null

  loadGraph: () => Promise<void>
  setDepth: (depth: number) => void
  setPreset: (preset: Preset) => void
  select: (id: string | null, side?: Side | null) => void
  hover: (id: string | null, side?: Face['side']) => void
  patchEntry: (patch: Partial<Entry>) => void
  applyParsed: (parsed: ParseResponse) => void
  /** The problem starts in another region: take the symptoms and open questions there. */
  moveTo: (id: string) => void
  dismissSuggestions: () => void
  removeNotCovered: () => void
  dropPlaceHint: () => void
  markUnread: () => void
  setReading: (reading: boolean) => void
  setAiAgreed: (agreed: boolean) => void
  runAnalysis: () => void
  setText: (text: string) => void
  next: () => void
  back: () => void
  /** Change one answer, then return to the result. */
  edit: (step: Step) => void
  /** Back to the first question. Answers are kept until `startOver`. */
  leave: () => void
  startOver: () => void
  setBodyStatus: (status: State['bodyStatus']) => void
  setBriefOpen: (open: boolean) => void
  setBannerBottom: (bottom: number) => void
  setCapture: (capture: State['capture']) => void
}

const CHEST = new Set(['chest_skin', 'chest_wall', 'heart', 'lungs'])

let inflight: AbortController | null = null
let timer: ReturnType<typeof setTimeout> | undefined

const merged = (current: Entry, added: Entry): Entry => ({
  sensations: union(current.sensations, added.sensations),
  associated: union(current.associated, added.associated),
  onset: added.onset ?? current.onset,
  duration: added.duration ?? current.duration,
  side: added.side ?? current.side,
})

/** A side belongs to the place it was written about: "left calf" says nothing about the lungs. */
function forRegion(parsed: ParseResponse, region: Region | undefined): ParseResponse {
  const about = parsed.region_id === region?.id || (!parsed.region_id && region?.area === 'legs')
  return region?.paired && about
    ? parsed
    : { ...parsed, side: null, suggested: { ...parsed.suggested, side: null } }
}

const sideMissing = (region: Region | undefined, entry: Entry | undefined) => !!region?.paired && !entry?.side

/** What an open question could still add to this check, or null. */
export function unconfirmedFor(id: string): Suggested | null {
  const { entries, reviews, graph } = useStore.getState()
  const entry = entries[id] ?? EMPTY_ENTRY
  const open = openSuggestions(id, entry, reviews[id])
  // Both sides can be more urgent than one, so an unanswered side is an open question.
  const region = graph?.regions.find((r) => r.id === id)
  return sideMissing(region, entry) ? { ...(open ?? NO_SUGGESTION), side: 'both' } : open
}

export const useStore = create<State>((set, get) => ({
  status: 'loading',
  graph: null,
  depth: 0,
  view: { kind: 'preset', id: 'anterior' },
  viewNonce: 0,
  selectedId: null,
  hoveredId: null,
  hoveredSide: null,
  entries: {},
  reviews: {},
  unplaced: null,
  lastRead: null,
  reading: false,
  aiAgreed: false,
  analysis: null,
  analysisStatus: 'idle',
  bodyStatus: 'loading',
  steps: [],
  step: 'signs',
  flowFor: null,
  editing: false,
  resume: null,
  text: '',
  briefOpen: false,
  bannerBottom: 0,
  capture: null,

  loadGraph: async () => {
    set({ status: 'loading' })
    try {
      set({ graph: await fetchRegions(), status: 'ready' })
    } catch {
      set({ status: 'error' })
    }
  },

  setDepth: (depth) => set({ depth }),

  setPreset: (id) => set((s) => ({ view: { kind: 'preset', id }, viewNonce: s.viewNonce + 1 })),

  select: (id, side) => {
    const region = get().graph?.regions.find((r) => r.id === id)
    if (!region) {
      inflight?.abort()
      clearTimeout(timer)
      set({ selectedId: null, analysis: null, analysisStatus: 'idle' })
      return
    }
    const changed = get().selectedId !== region.id
    const waiting = get().unplaced
    const parsed = waiting && forRegion(waiting.parsed, region)
    const turned = region.paired && !!side && side !== get().entries[region.id]?.side
    set((s) => ({
      ...(parsed && {
        unplaced: null,
        lastRead: { region: region.id, parsed },
        reviews: { ...s.reviews, [region.id]: mergeReview(s.reviews[region.id], parsed, null) },
      }),
      ...((parsed || turned) && {
        entries: {
          ...s.entries,
          [region.id]: {
            ...merged(s.entries[region.id] ?? EMPTY_ENTRY, parsed ?? EMPTY_ENTRY),
            // The side that was tapped wins over the one in the text.
            ...(turned && { side }),
          },
        },
      }),
      selectedId: region.id,
      // The list row under the pointer unmounts without a leave event.
      hoveredId: null,
      depth: LAYERS.findIndex((l) => l.id === region.depth_layer),
      view: { kind: 'region', id: region.id },
      viewNonce: s.viewNonce + 1,
      // Never leave another region's result on screen.
      analysis: changed ? null : s.analysis,
    }))
    // The profile covers the check and gives it back, so the same place keeps its question.
    if (get().flowFor !== region.id || parsed) {
      const steps = stepsFor(region, get().entries[region.id] ?? EMPTY_ENTRY, !!parsed)
      set({ steps, step: steps[0], flowFor: region.id, editing: false, resume: null })
    }
    if (changed || waiting || turned) get().runAnalysis()
  },

  hover: (hoveredId, side = null) => set({ hoveredId, hoveredSide: side }),

  patchEntry: (patch) => {
    const id = get().selectedId
    if (!id) return
    set((s) => ({
      entries: { ...s.entries, [id]: { ...(s.entries[id] ?? EMPTY_ENTRY), ...patch } },
      reviews: {
        ...s.reviews,
        [id]: {
          ...(s.reviews[id] ?? EMPTY_REVIEW),
          // Choosing a side does not answer which symptoms the text meant.
          ...(Object.keys(patch).some((k) => k !== 'side') && { blocked: null }),
        },
      },
    }))
    get().runAnalysis()
  },

  applyParsed: (parsed) => {
    // The text decides the region, except when a chest region is already open:
    // "tight and spreading to my left arm" still describes the chest.
    const open = get().selectedId
    const hint = parsed.suggested.region_id
    const regions = get().graph?.regions
    const areaOf = (id: string | null) => regions?.find((r) => r.id === id)?.area ?? null
    // A leg problem is its own place, except swelling: with chest symptoms that can be a clot.
    const aboutLeg = parsed.area === 'legs' || areaOf(parsed.region_id) === 'legs'
    // An emergency on screen is never replaced by a text about another place.
    const alarm = get().analysis?.triage.level === 'emergency'
    const inChest =
      open !== null && CHEST.has(open) && (!aboutLeg || alarm || parsed.associated.includes('swollen_leg'))
    // With only a hint of another place, ask instead of assuming the open region.
    const unsure =
      !parsed.region_id &&
      ((hint !== null && hint !== open) || (parsed.area !== null && parsed.area !== areaOf(open) && !alarm))
    const target = inChest ? open : (parsed.region_id ?? (unsure ? null : open))
    set({ unplaced: null })
    if (!target) {
      // An older result must not look like the answer to this text.
      get().select(null)
      const keep =
        !foundNothing(parsed) ||
        !foundNothing({ ...parsed, ...parsed.suggested }) ||
        parsed.area !== null ||
        hint !== null ||
        (askedAI(parsed) && parsed.incomplete)
      set({ lastRead: { region: null, parsed }, unplaced: keep ? { parsed, hint } : null })
      return
    }
    // Keywords alone never ask about the region, only the AI reader does.
    const other =
      parsed.engine === 'ai' ? ([parsed.region_id, hint].find((r) => r && r !== target) ?? null) : null
    const fitting = forRegion(
      parsed,
      regions?.find((r) => r.id === target),
    )
    set((s) => ({
      lastRead: { region: target, parsed: fitting },
      entries: { ...s.entries, [target]: merged(s.entries[target] ?? EMPTY_ENTRY, fitting) },
      reviews: { ...s.reviews, [target]: mergeReview(s.reviews[target], fitting, other) },
    }))
    if (open !== target) {
      get().select(target)
      const region = regions?.find((r) => r.id === target)
      if (region) {
        const steps = stepsFor(region, get().entries[target] ?? EMPTY_ENTRY, true)
        set({ steps, step: steps[0], resume: null })
      }
    } else get().runAnalysis()
  },

  moveTo: (id) => {
    const from = get().selectedId
    if (!from || from === id) return
    set((s) => {
      const review = s.reviews[from] ?? EMPTY_REVIEW
      const there = s.reviews[id] ?? EMPTY_REVIEW
      return {
        lastRead: null,
        entries: { ...s.entries, [id]: merged(s.entries[id] ?? EMPTY_ENTRY, { ...(s.entries[from] ?? EMPTY_ENTRY), side: null }) },
        reviews: {
          ...s.reviews,
          [from]: EMPTY_REVIEW,
          [id]: {
            suggested: {
              region_id: null,
              sensations: union(there.suggested.sensations, review.suggested.sensations),
              associated: union(there.suggested.associated, review.suggested.associated),
              onset: review.suggested.onset ?? there.suggested.onset,
              duration: review.suggested.duration ?? there.suggested.duration,
              side: there.suggested.side,
            },
            incomplete: there.incomplete || review.incomplete,
            notCovered: union(there.notCovered, review.notCovered),
            blocked: review.blocked,
          },
        },
      }
    })
    get().select(id)
    set((s) => ({ steps: ['check', ...s.steps.filter((x) => x !== 'check')], step: 'check' }))
  },

  dismissSuggestions: () => {
    const id = get().selectedId
    if (!id) return
    set((s) => ({
      reviews: { ...s.reviews, [id]: { ...(s.reviews[id] ?? EMPTY_REVIEW), suggested: NO_SUGGESTION } },
    }))
    get().runAnalysis()
  },

  removeNotCovered: () => {
    const id = get().selectedId
    if (!id) return
    set((s) => ({
      reviews: { ...s.reviews, [id]: { ...(s.reviews[id] ?? EMPTY_REVIEW), incomplete: false, notCovered: [] } },
    }))
  },

  dropPlaceHint: () => set((s) => ({ unplaced: s.unplaced && { ...s.unplaced, hint: null } })),

  markUnread: () => {
    const id = get().selectedId
    set((s) => ({
      lastRead: { region: id, parsed: null },
      reviews: id ? { ...s.reviews, [id]: { ...(s.reviews[id] ?? EMPTY_REVIEW), blocked: 'unread' } } : s.reviews,
    }))
  },

  setReading: (reading) => set({ reading }),
  setAiAgreed: (aiAgreed) => set({ aiAgreed }),

  runAnalysis: () => {
    const id = get().selectedId
    if (!id) return
    inflight?.abort()
    clearTimeout(timer)
    set({ analysisStatus: 'loading' })
    const controller = new AbortController()
    inflight = controller
    timer = setTimeout(async () => {
      try {
        const entry = get().entries[id] ?? EMPTY_ENTRY
        const analysis = await analyze(id, entry, unconfirmedFor(id), controller.signal)
        if (controller.signal.aborted) return
        const alarm = analysis.triage.level === 'emergency' && get().analysis?.triage.level !== 'emergency'
        // An emergency ends the questions at once.
        const { step, editing, resume } = get()
        const urgentNow = analysis.triage.level === 'emergency'
        set({
          analysis,
          analysisStatus: 'ready',
          ...(alarm && { step: 'result', editing: false, resume: resume ?? (editing || step === 'result' ? null : step) }),
          ...(!urgentNow && resume && step === 'result' && { step: resume, resume: null }),
        })
      } catch {
        // A stale "no red flag" is worse than none, so a failure clears the result.
        if (!controller.signal.aborted) set({ analysis: null, analysisStatus: 'error' })
      }
    }, 80)
  },

  setText: (text) => set({ text }),
  next: () =>
    set((s) => ({
      ...(s.editing && s.resume && s.analysis && s.analysis.triage.level !== 'emergency' && { resume: null }),
      step: s.editing
        ? s.resume && s.analysis && s.analysis.triage.level !== 'emergency'
          ? s.resume
          : 'result'
        : (s.steps[s.steps.indexOf(s.step) + 1] ?? 'result'),
      editing: false,
    })),
  back: () => {
    const { steps, step, editing } = get()
    if (editing) return set({ step: 'result', editing: false })
    const before = steps[steps.indexOf(step) - 1]
    if (before) set({ step: before })
    else get().leave()
  },
  edit: (step) => set({ step, editing: true }),
  leave: () => {
    get().select(null)
    get().setPreset('anterior')
    set({ flowFor: null, editing: false, resume: null, depth: 0 })
  },
  startOver: () => {
    get().leave()
    set({ entries: {}, reviews: {}, unplaced: null, lastRead: null, text: '' })
  },

  setBodyStatus: (bodyStatus) => set({ bodyStatus }),
  setBriefOpen: (briefOpen) => set({ briefOpen }),
  setBannerBottom: (bannerBottom) => set({ bannerBottom }),
  setCapture: (capture) => set({ capture }),
}))

export const useSelectedRegion = (): Region | null =>
  useStore((s) => s.graph?.regions.find((r) => r.id === s.selectedId) ?? null)

export const useEntry = (): Entry =>
  useStore((s) => (s.selectedId ? s.entries[s.selectedId] : undefined) ?? EMPTY_ENTRY)

/** Why the calm result on screen must not be shown yet, or null. */
export const useHold = (): Hold | null =>
  useStore((s) => {
    if (!s.analysis || !s.selectedId) return null
    const region = s.graph?.regions.find((r) => r.id === s.selectedId)
    return holdReason(s.analysis, s.reviews[s.selectedId], sideMissing(region, s.entries[s.selectedId]))
  })

/** The copies of the selected region on the body: one side, or both. */
export function useFaces(): Face[] {
  const region = useSelectedRegion()
  const { side } = useEntry()
  return useMemo(() => (region ? facesOf(region, side) : []), [region, side])
}

/** Signs in a text without a place that are an emergency wherever they are. */
export function useUnplacedSigns() {
  const signs = useStore((s) => s.graph?.anywhere)
  const parsed = useStore((s) => s.unplaced?.parsed)
  return useMemo(() => {
    const said = parsed ? [...parsed.associated, ...parsed.suggested.associated] : []
    return signs?.filter((a) => said.includes(a.id)) ?? []
  }, [signs, parsed])
}

/** An emergency on screen, with or without a place. Nothing may cover it. */
export function useEmergency(): boolean {
  const signs = useUnplacedSigns()
  return useStore((s) => s.analysis?.triage.level === 'emergency') || signs.length > 0
}

export const toggle = <T extends string | Sensation>(list: T[], item: T): T[] =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
