import { durationLabel, formatCoordinates, layerLabel, onsetLabel, sensationLabel } from './labels'
import type { Analysis, Entry, Region } from './types'

export interface Brief {
  created: string
  facts: { label: string; value: string }[]
  flagStatus: string
}

export function buildBrief(
  region: Region,
  entry: Entry,
  analysis: Analysis,
  names: Record<string, string>,
): Brief {
  const list = (items: string[]) => (items.length ? items.join(', ') : 'None entered')
  return {
    created: new Date().toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' }),
    facts: [
      { label: 'Region', value: `${region.name} (${region.subtitle})` },
      {
        label: 'Model position',
        value: formatCoordinates(region.anchor)
          .map((c) => `${c.axis} ${c.value}`)
          .join(' · '),
      },
      { label: 'Depth layer', value: layerLabel(region.depth_layer) },
      { label: 'Sensation', value: list(entry.sensations.map(sensationLabel)) },
      { label: 'Also present', value: list(entry.associated.map((id) => names[id] ?? id)) },
      { label: 'Onset', value: onsetLabel(entry.onset) ?? 'Not entered' },
      { label: 'Duration', value: durationLabel(entry.duration) ?? 'Not entered' },
    ],
    flagStatus: analysis.red_flags.length
      ? `${analysis.red_flags.length} matched`
      : 'None matched. This does not rule out a serious cause.',
  }
}

export function briefToText(brief: Brief, analysis: Analysis): string {
  return [
    'PRE-VISIT TELEMETRY BRIEF',
    `Created ${brief.created}`,
    '',
    ...brief.facts.map((f) => `${f.label}: ${f.value}`),
    '',
    `Red flags: ${brief.flagStatus}`,
    ...analysis.red_flags.map((f) => `- [${f.level.toUpperCase()}] ${f.title}. ${f.guidance}`),
    `Suggested action: ${analysis.triage.headline}. ${analysis.triage.action}`,
    '',
    'Questions for the doctor:',
    ...analysis.questions.map((q, i) => `${i + 1}. ${q}`),
    '',
    analysis.disclaimer,
  ].join('\n')
}
