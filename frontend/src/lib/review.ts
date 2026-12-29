import type { Analysis, Entry, ParseResponse, Suggested } from './types'

/** What a typed text left open for one region. Kept until the person deals with it. */
export interface Review {
  suggested: Suggested
  incomplete: boolean
  notCovered: string[]
  /** The last text was not understood at all, or never reached the server. */
  blocked: 'empty' | 'unread' | null
}

export const NO_SUGGESTION: Suggested = {
  region_id: null,
  sensations: [],
  associated: [],
  onset: null,
  duration: null,
  side: null,
}
export const EMPTY_REVIEW: Review = {
  suggested: NO_SUGGESTION,
  incomplete: false,
  notCovered: [],
  blocked: null,
}

export const union = <T>(a: T[], b: T[]) => [...new Set([...a, ...b])]

const isEmpty = (s: Entry) => !s.sensations.length && !s.associated.length && !s.onset && !s.duration

/** AI was asked for, even if keywords had to answer. */
export const askedAI = (p: ParseResponse) => p.engine === 'ai' || p.ai_unavailable
export const foundNothing = (p: ParseResponse) => isEmpty(p)

/** Suggestions that are still open, or null. Anything already entered needs no question. */
export function openSuggestions(regionId: string, entry: Entry, review: Review | undefined): Suggested | null {
  if (!review) return null
  const s = review.suggested
  const open: Suggested = {
    region_id: s.region_id === regionId ? null : s.region_id,
    sensations: s.sensations.filter((x) => !entry.sensations.includes(x)),
    associated: s.associated.filter((x) => !entry.associated.includes(x)),
    onset: s.onset === entry.onset ? null : s.onset,
    duration: s.duration === entry.duration ? null : s.duration,
    side: s.side === entry.side ? null : s.side,
  }
  return open.region_id || open.side || !isEmpty(open) ? open : null
}

/** Adds what a new text left open. Nothing from an earlier text is dropped silently. */
export function mergeReview(old: Review | undefined, parsed: ParseResponse, otherRegion: string | null): Review {
  const before = old ?? EMPTY_REVIEW
  const s = parsed.suggested
  return {
    suggested: {
      region_id: otherRegion ?? before.suggested.region_id,
      sensations: union(before.suggested.sensations, s.sensations),
      associated: union(before.suggested.associated, s.associated),
      onset: s.onset ?? before.suggested.onset,
      duration: s.duration ?? before.suggested.duration,
      side: s.side ?? before.suggested.side,
    },
    incomplete: before.incomplete || parsed.incomplete,
    notCovered: union(before.notCovered, parsed.not_covered),
    blocked: askedAI(parsed) && foundNothing(parsed) && isEmpty(s) ? 'empty' : null,
  }
}

export type Hold = 'side' | 'question' | 'empty' | 'unread'

/** Why a calm result must not be shown yet. "Today" and "Emergency" are never hidden. */
export function holdReason(analysis: Analysis, review: Review | undefined, sideMissing: boolean): Hold | null {
  const { level } = analysis.triage
  if (level === 'urgent' || level === 'emergency') return null
  return review?.blocked ?? (analysis.may_rise ? (sideMissing ? 'side' : 'question') : null)
}
