import { create } from 'zustand'
import { analyze, fetchRegions } from './lib/api'
import { LAYERS } from './lib/labels'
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
  applyParsed: (parsed: ParseResponse) => string | null
  runAnalysis: () => void
  setBodyStatus: (status: State['bodyStatus']) => void
  setBriefOpen: (open: boolean) => void
  setBannerBottom: (bottom: number) => void
  setCapture: (capture: State['capture']) => void
}

const CHEST = new Set(['chest_skin', 'chest_wall', 'heart', 'lungs'])

let inflight: AbortController | null = null
let timer: ReturnType<typeof setTimeout> | undefined

const union = <T>(a: T[], b: T[]) => [...new Set([...a, ...b])]

export const useStore = create<State>((set, get) => ({
  status: 'loading',
  graph: null,
  depth: 0,
  view: { kind: 'preset', id: 'anterior' },
  viewNonce: 0,
  selectedId: null,
  hoveredId: null,
  entries: {},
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
    set((s) => ({
      selectedId: region.id,
      // The list row under the pointer unmounts without a leave event.
      hoveredId: null,
      depth: LAYERS.findIndex((l) => l.id === region.depth_layer),
      view: { kind: 'region', id: region.id },
      viewNonce: s.viewNonce + 1,
      // Never leave another region's result on screen.
      analysis: changed ? null : s.analysis,
    }))
    if (changed) get().runAnalysis()
  },

  hover: (hoveredId) => set({ hoveredId }),

  patchEntry: (patch) => {
    const id = get().selectedId
    if (!id) return
    set((s) => ({
      entries: { ...s.entries, [id]: { ...(s.entries[id] ?? EMPTY_ENTRY), ...patch } },
    }))
    get().runAnalysis()
  },

  applyParsed: (parsed) => {
    // The text decides the region, except when a chest region is already open:
    // "tight and spreading to my left arm" still describes the chest.
    const open = get().selectedId
    const target = open && CHEST.has(open) ? open : (parsed.region_id ?? open)
    if (!target) return null
    if (get().selectedId !== target) get().select(target)
    const current = get().entries[target] ?? EMPTY_ENTRY
    get().patchEntry({
      sensations: union(current.sensations, parsed.sensations),
      associated: union(current.associated, parsed.associated),
      onset: parsed.onset ?? current.onset,
      duration: parsed.duration ?? current.duration,
    })
    return target
  },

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
        const analysis = await analyze(id, get().entries[id] ?? EMPTY_ENTRY, controller.signal)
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

export const toggle = <T extends string | Sensation>(list: T[], item: T): T[] =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
