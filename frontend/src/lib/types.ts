// Mirrors backend/app/models.py.

export type Vec3 = [number, number, number]
export type DepthLayer = 'skin' | 'msk' | 'visceral' | 'neural'
export type Sensation = 'sharp' | 'dull' | 'radiating' | 'numbness' | 'tightness'
export type Side = 'left' | 'right' | 'both'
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
  area: string
  /** Exists on both sides. Anchor and pathways describe one; `lib/sides.ts` mirrors them. */
  paired: boolean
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
  /** Offered in every region. Each one alone is an emergency. */
  anywhere: { id: string; label: string; guidance: string }[]
  areas: { id: string; name: string }[]
  regions: Region[]
  /** The server can read text with AI. The person must still agree first. */
  ai_reading: boolean
  /** Text is read by a model on this computer, so nothing is sent and nobody has to agree. */
  device_reading: boolean
}

export interface Entry {
  sensations: Sensation[]
  associated: string[]
  onset: Onset | null
  duration: Duration | null
  /** Only for regions that exist on both sides. */
  side: Side | null
}

/** Things the person may have meant. Never applied until they confirm. */
export interface Suggested extends Entry {
  region_id: string | null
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
  /** Confirming an open suggestion could make this more urgent. */
  may_rise: boolean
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
  /** A body area was named, but no place in it. */
  area: string | null
  negated: string[]
  suggested: Suggested
  incomplete: boolean
  not_covered: string[]
  /** Tag -> the person's own words it was read from. */
  quotes: Record<string, string>
  /** AI was asked for but did not answer, so this is the keyword result. */
  ai_unavailable: boolean
}

// --------------------------------------------------------------------------
// Health profile: mirrors backend/app/profile_models.py
// --------------------------------------------------------------------------

export type YesNo = 'yes' | 'no' | 'unsure'

export interface Medicine {
  name: string
  dose: string
}

/** Null, or an empty list without its `no_…` mark, means "not answered". It never means "no". */
export interface Answers {
  birth_year: number | null
  sex: 'female' | 'male' | 'intersex' | null
  pregnant: YesNo | null
  height_cm: number | null
  weight_kg: number | null
  conditions: string[]
  other_conditions: string[]
  no_conditions: boolean
  family: string[]
  no_family: boolean
  medicines: Medicine[]
  no_medicines: boolean
  blood_thinner: YesNo | null
  allergies: string[]
  no_allergies: boolean
  smoking: 'no' | 'past' | 'yes' | null
  alcohol: 'none' | 'some' | 'most' | null
  active_days: '0' | '1-2' | '3-4' | '5-7' | null
  sleep: 'under_6' | '6_to_8' | 'over_8' | null
}

export interface HealthPoint {
  id: string
  label: string
  group: 'about' | 'conditions' | 'family' | 'medicines' | 'allergies' | 'lifestyle'
  /** An organ to light up, "whole" for the whole body, or null when no single place fits. */
  body: string | null
  since: string
}

/** Something to raise with a doctor. Never a statement that the person has it. */
export interface Topic {
  id: string
  title: string
  because: string
  /** Ids of the health points behind it. */
  points: string[]
  ask: string
  see: string
  source: { title: string; url: string }
  /** Advice from the source that may be more urgent than the result on screen. */
  note: string | null
}

/** A condition typed in the person's own words that may be one from the list. */
export interface Unclear {
  text: string
  id: string
  label: string
}

/** A symptom check the person chose to keep. The text they typed is never part of it. */
export interface SavedCheck extends Entry {
  id: string
  at: string
  region_id: string
  /** The result on that day. It says nothing about today. */
  level: TriageLevel
  /** Both null means the person has not said. */
  still: string | null
  gone: string | null
}

export interface Reading {
  id: string
  kind: string
  value: number
  lower: number | null
  at: string
}

export interface Dose {
  dose: string
  /** Null means the person has not said. `noted` is the day the app was told. */
  start: string | null
  noted: string
}

export interface CourseInput {
  name: string
  doses: Dose[]
  stopped: string | null
  end: string | null
}

/** One medicine over time. The last dose is the current one. */
export interface Course extends CourseInput {
  id: string
}

export interface Tracking {
  checks: SavedCheck[]
  readings: Reading[]
  medicines: Course[]
}

export interface ReportInput {
  title: string
  kind: string
  /** The date on the report. Null means the person has not said. */
  day: string | null
}

/** A stored file. The app keeps it and never reads what is in it. */
export interface Report extends ReportInput {
  id: string
  added: string
  type: 'pdf' | 'jpeg' | 'png' | 'webp' | 'heic'
  size: number
}

export interface Measurement {
  id: string
  label: string
  unit: string
  /** Limits against typing mistakes. They say nothing about what is healthy. */
  min: number
  max: number
  lower: { min: number; max: number } | null
  span: number
}

export interface Profile {
  name: string
  answers: Answers
  points: HealthPoint[]
  topics: Topic[]
  unclear: Unclear[]
  tracking: Tracking
  reports: Report[]
  step: number
  done: boolean
  revision: number
}

export interface ProfileCatalog {
  conditions: { id: string; label: string; body: string | null; common: boolean }[]
  family: { id: string; label: string }[]
  measurements: Measurement[]
  report_kinds: { id: string; label: string }[]
}

export interface OpenedProfile {
  token: string
  profile: Profile
  recovery_code: string | null
}
