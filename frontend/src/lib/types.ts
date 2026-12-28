// Mirrors backend/app/models.py.

export type Vec3 = [number, number, number]
export type DepthLayer = 'skin' | 'msk' | 'visceral' | 'neural'
export type Sensation = 'sharp' | 'dull' | 'radiating' | 'numbness' | 'tightness'
export type Onset = 'sudden' | 'gradual'
export type Duration = 'minutes' | 'hours' | 'days' | 'weeks' | 'months'
export type TriageLevel = 'routine' | 'soon' | 'urgent' | 'emergency'
export type Fit = 'unscored' | 'strong' | 'partial' | 'weak'

export interface Pathway {
  id: string
  zone: string
  via: string
  points: Vec3[]
}

export interface Region {
  id: string
  name: string
  subtitle: string
  depth_layer: DepthLayer
  anchor: Vec3
  view: 'anterior' | 'posterior' | 'left'
  innervated_by: string[]
  referred_zones: string[]
  pathways: Pathway[]
  associated: { id: string; label: string }[]
  red_flags: { id: string; level: TriageLevel; title: string }[]
}

export interface RegionsResponse {
  version: string
  emergency_numbers: { region: string; number: string }[]
  associated_symptoms: Record<string, string>
  regions: Region[]
}

export interface Entry {
  sensations: Sensation[]
  associated: string[]
  onset: Onset | null
  duration: Duration | null
}

export interface Differential {
  id: string
  name: string
  serious: boolean
  summary: string
  fit: Fit
  matches: string[]
  missing: string[]
  reasoning: string
}

export interface Analysis {
  region_id: string
  has_input: boolean
  triage: {
    level: TriageLevel
    headline: string
    action: string
    first_contact: string
    specialties: string[]
  }
  red_flags: {
    id: string
    level: TriageLevel
    title: string
    guidance: string
    source: { title: string; url: string }
  }[]
  differentials: { system: string; items: Differential[] }[]
  questions: string[]
  disclaimer: string
}

export interface ParseResponse extends Entry {
  engine: string
  region_id: string | null
  negated: string[]
  /** Things the person may have meant. Never apply without their confirmation. */
  suggested: Entry & { region_id: string | null }
  incomplete: boolean
  not_covered: string[]
  /** AI was asked for but did not answer, so this is the keyword result. */
  ai_unavailable: boolean
}
