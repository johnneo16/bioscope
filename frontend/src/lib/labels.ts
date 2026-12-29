import type { DepthLayer, Duration, Fit, Onset, Sensation, TriageLevel, Vec3 } from './types'

export const LAYERS: { id: DepthLayer; label: string; short: string }[] = [
  { id: 'skin', label: 'Skin', short: 'Skin' },
  { id: 'msk', label: 'Muscles and bones', short: 'Bones' },
  { id: 'visceral', label: 'Organs', short: 'Organs' },
  { id: 'neural', label: 'Nerves', short: 'Nerves' },
]

export const SENSATIONS: { id: Sensation; label: string }[] = [
  { id: 'sharp', label: 'Sharp or stabbing' },
  { id: 'dull', label: 'Dull or aching' },
  { id: 'radiating', label: 'Spreads to another place' },
  { id: 'numbness', label: 'Numb or tingling' },
  { id: 'tightness', label: 'Tight, heavy or squeezing' },
]

export const ONSETS: { id: Onset; label: string }[] = [
  { id: 'sudden', label: 'Suddenly' },
  { id: 'gradual', label: 'Slowly, over time' },
]

export const DURATIONS: { id: Duration; label: string; long: string }[] = [
  { id: 'minutes', label: '< 1 h', long: 'Less than an hour' },
  { id: 'hours', label: 'Hours', long: 'A few hours' },
  { id: 'days', label: 'Days', long: 'A few days' },
  { id: 'weeks', label: 'Weeks', long: 'A few weeks' },
  { id: 'months', label: '3+ mo', long: 'Three months or more' },
]

export const LEVELS: Record<TriageLevel, { label: string; color: string }> = {
  routine: { label: 'Routine', color: '#F0E3CB' },
  soon: { label: 'Within days', color: '#F0E3CB' },
  urgent: { label: 'Today', color: '#F59E0B' },
  emergency: { label: 'Emergency', color: '#EF4444' },
}

export const FITS: Record<Fit, string> = {
  unscored: '',
  strong: 'Fits several answers',
  partial: 'Fits one or some',
  weak: 'Fits none so far',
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
