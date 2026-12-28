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
import type { Analysis, Entry, ParseResponse, Region, RegionsResponse, Sensation } from './lib/types'

export type Preset = 'anterior' | 'posterior' | 'thorax'
export type View = { kind: 'preset'; id: Preset } | { kind: 'region'; id: string }

export const EMPTY_ENTRY: Entry = { sensations: [], associated: [], onset: null, duration: null }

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
  briefOpen: boolean
  /** Lower edge of the emergency banner in CSS pixels, or 0. The body is framed below it. */
  bannerBottom: number
  /** Set by the canvas: returns a still of the current 3D view. */
  capture: (() => string | null) | null

  loadGraph: () => Promise<void>
  setDepth: (depth: number) => void
  setPreset: (preset: Preset) => void
  select: (id: string | null) => void
  hover: (id: string | null) => void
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
})

export const useStore = create<State>((set, get) => ({
  status: 'loading',
  graph: null,
  depth: 0,
  view: { kind: 'preset', id: 'anterior' },
  viewNonce: 0,
  selectedId: null,
  hoveredId: null,
  entries: {},
  reviews: {},
  unplaced: null,
  lastRead: null,
  reading: false,
  aiAgreed: false,
  analysis: null,
  analysisStatus: 'idle',
  bodyStatus: 'loading',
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

  select: (id) => {
    const region = get().graph?.regions.find((r) => r.id === id)
    if (!region) {
      inflight?.abort()
      clearTimeout(timer)
      set({ selectedId: null, analysis: null, analysisStatus: 'idle' })
      return
    }
    const changed = get().selectedId !== region.id
    const waiting = get().unplaced
    set((s) => ({
      ...(waiting && {
        unplaced: null,
        lastRead: { region: region.id, parsed: waiting.parsed },
        entries: { ...s.entries, [region.id]: merged(s.entries[region.id] ?? EMPTY_ENTRY, waiting.parsed) },
        reviews: { ...s.reviews, [region.id]: mergeReview(s.reviews[region.id], waiting.parsed, null) },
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
    if (changed || waiting) get().runAnalysis()
  },

  hover: (hoveredId) => set({ hoveredId }),

  patchEntry: (patch) => {
    const id = get().selectedId
    if (!id) return
    set((s) => ({
      entries: { ...s.entries, [id]: { ...(s.entries[id] ?? EMPTY_ENTRY), ...patch } },
      reviews: { ...s.reviews, [id]: { ...(s.reviews[id] ?? EMPTY_REVIEW), blocked: null } },
    }))
    get().runAnalysis()
  },

  applyParsed: (parsed) => {
    // The text decides the region, except when a chest region is already open:
    // "tight and spreading to my left arm" still describes the chest.
    const open = get().selectedId
    const hint = parsed.suggested.region_id
    const inChest = open !== null && CHEST.has(open)
    // With only a hint of another place, ask instead of assuming the open region.
    const unsure = !parsed.region_id && hint !== null && hint !== open
    const target = inChest ? open : (parsed.region_id ?? (unsure ? null : open))
    set({ unplaced: null })
    if (!target) {
      // An older result must not look like the answer to this text.
      get().select(null)
      const keep = askedAI(parsed) && (hint !== null || parsed.incomplete || !foundNothing(parsed))
      set({ lastRead: { region: null, parsed }, unplaced: keep ? { parsed, hint } : null })
      return
    }
    // Keywords alone never ask about the region, only the AI reader does.
    const other =
      parsed.engine === 'ai' ? ([parsed.region_id, hint].find((r) => r && r !== target) ?? null) : null
    set((s) => ({
      lastRead: { region: target, parsed },
      entries: { ...s.entries, [target]: merged(s.entries[target] ?? EMPTY_ENTRY, parsed) },
      reviews: { ...s.reviews, [target]: mergeReview(s.reviews[target], parsed, other) },
    }))
    if (open !== target) get().select(target)
    else get().runAnalysis()
  },

  moveTo: (id) => {
    const from = get().selectedId
    if (!from || from === id) return
    set((s) => {
      const review = s.reviews[from] ?? EMPTY_REVIEW
      const there = s.reviews[id] ?? EMPTY_REVIEW
      return {
        lastRead: null,
        entries: { ...s.entries, [id]: merged(s.entries[id] ?? EMPTY_ENTRY, s.entries[from] ?? EMPTY_ENTRY) },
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
            },
            incomplete: there.incomplete || review.incomplete,
            notCovered: union(there.notCovered, review.notCovered),
            blocked: review.blocked,
          },
        },
      }
    })
    get().select(id)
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
        const open = openSuggestions(id, entry, get().reviews[id])
        const analysis = await analyze(id, entry, open, controller.signal)
        if (!controller.signal.aborted) set({ analysis, analysisStatus: 'ready' })
      } catch {
        // A stale "no red flag" is worse than none, so a failure clears the result.
        if (!controller.signal.aborted) set({ analysis: null, analysisStatus: 'error' })
      }
    }, 80)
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
  useStore((s) => (s.analysis && s.selectedId ? holdReason(s.analysis, s.reviews[s.selectedId]) : null))

export const toggle = <T extends string | Sensation>(list: T[], item: T): T[] =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
