import type { DepthLayer, Duration, Fit, Onset, Sensation, TriageLevel, Vec3 } from './types'

export const LAYERS: { id: DepthLayer; label: string; short: string }[] = [
  { id: 'skin', label: 'Skin', short: 'Skin' },
  { id: 'msk', label: 'Musculoskeletal', short: 'Bone' },
  { id: 'visceral', label: 'Organs / Vascular', short: 'Organs' },
  { id: 'neural', label: 'Neural Pathways', short: 'Nerves' },
]

export const SENSATIONS: { id: Sensation; label: string }[] = [
  { id: 'sharp', label: 'Sharp' },
  { id: 'dull', label: 'Dull' },
  { id: 'radiating', label: 'Radiating' },
  { id: 'numbness', label: 'Numbness' },
  { id: 'tightness', label: 'Tightness' },
]

export const ONSETS: { id: Onset; label: string }[] = [
  { id: 'sudden', label: 'Sudden' },
  { id: 'gradual', label: 'Gradual' },
]

export const DURATIONS: { id: Duration; label: string; long: string }[] = [
  { id: 'minutes', label: '< 1 h', long: 'Less than an hour' },
  { id: 'hours', label: 'Hours', long: 'A few hours' },
  { id: 'days', label: 'Days', long: 'A few days' },
  { id: 'weeks', label: 'Weeks', long: 'A few weeks' },
  { id: 'months', label: '3+ mo', long: 'Three months or more' },
]

export const LEVELS: Record<TriageLevel, { label: string; color: string }> = {
  routine: { label: 'Routine', color: '#38BDF8' },
  soon: { label: 'Within days', color: '#38BDF8' },
  urgent: { label: 'Today', color: '#F59E0B' },
  emergency: { label: 'Emergency', color: '#EF4444' },
}

export const FITS: Record<Fit, string> = {
  unscored: 'Not compared yet',
  strong: 'Several matches',
  partial: 'Some match',
  weak: 'No match so far',
}

const labelOf = <T extends string>(list: { id: T; label: string; long?: string }[], id: T | null) => {
  const item = list.find((x) => x.id === id)
  return item ? (item.long ?? item.label) : null
}
export const layerLabel = (id: DepthLayer) => labelOf(LAYERS, id) ?? id
export const sensationLabel = (id: Sensation) => labelOf(SENSATIONS, id) ?? id
export const onsetLabel = (id: Onset | null) => labelOf(ONSETS, id)
export const durationLabel = (id: Duration | null) => labelOf(DURATIONS, id)

/** Body space is metres: +x patient left, +y up from the floor, +z towards the front. */
export function formatCoordinates([x, y, z]: Vec3): { axis: string; value: string }[] {
  const cm = (v: number) => `${Math.abs(v * 100).toFixed(1)} cm`
  return [
    { axis: x === 0 ? 'Midline' : x > 0 ? 'Left' : 'Right', value: cm(x) },
    { axis: 'Height', value: cm(y) },
    { axis: z >= 0 ? 'Front' : 'Back', value: cm(z) },
  ]
}
