import { durationLabel, layerLabel, onsetLabel, sensationLabel } from './labels'
import { openSuggestions, type Review } from './review'
import { placeCoordinates, placeName, SIDES } from './sides'
import { isReport, REPORTS_TITLE } from './reports'
import type { TrackingChoice } from './tracking'
import type { Analysis, Entry, HealthPoint, Region, Topic } from './types'

export interface Brief {
  created: string
  facts: { label: string; value: string }[]
  flagStatus: string
  /** What the check does not cover, so the doctor does not read it as complete. */
  gaps: string[]
}

export function buildBrief(
  region: Region,
  entry: Entry,
  analysis: Analysis,
  names: Record<string, string>,
  review: Review,
): Brief {
  const list = (items: string[]) => (items.length ? items.join(', ') : 'None entered')
  const open = openSuggestions(region.id, entry, review)
  const maybe = [
    ...(open?.sensations.map(sensationLabel) ?? []),
    ...(open?.associated.map((id) => names[id] ?? id) ?? []),
    ...(open?.side ? [`side: ${open.side}`] : []),
  ]
  return {
    created: new Date().toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' }),
    facts: [
      { label: 'Region', value: `${placeName(region, entry.side)} (${region.subtitle})` },
      ...(region.paired
        ? [{ label: 'Side', value: SIDES.find((s) => s.id === entry.side)?.label ?? 'Not chosen' }]
        : []),
      {
        label: 'Model position',
        value: placeCoordinates(region, entry.side)
          .map((c) => `${c.axis} ${c.value}`)
          .join(' · '),
      },
      { label: 'Depth layer', value: layerLabel(region.depth_layer) },
      { label: 'Sensation', value: list(entry.sensations.map(sensationLabel)) },
      { label: 'Also present', value: list(entry.associated.map((id) => names[id] ?? id)) },
      { label: 'Onset', value: onsetLabel(entry.onset) ?? 'Not entered' },
      { label: 'Duration', value: durationLabel(entry.duration) ?? 'Not entered' },
    ],
    gaps: [
      ...(maybe.length ? [`Possible, not confirmed: ${maybe.join(', ')}.`] : []),
      ...(review.incomplete
        ? [
            review.notCovered.length
              ? `Also written, not checked: ${review.notCovered.map((q) => `“${q}”`).join(', ')}.`
              : 'Part of what was written could not be checked.',
          ]
        : []),
    ],
    flagStatus: analysis.red_flags.length
      ? `${analysis.red_flags.length} matched`
      : 'None matched. This does not rule out a serious cause.',
  }
}

export interface ProfilePart {
  /** `long` facts have a line for each date. */
  facts: { label: string; value: string; long?: boolean }[]
  questions: string[]
}

/** Only what the person ticked. A question goes in only with every condition behind it. */
export function profilePart(
  points: HealthPoint[],
  tracking: TrackingChoice[],
  chosen: string[],
  topics: Topic[],
): ProfilePart {
  const picked = points.filter((p) => chosen.includes(p.id))
  const kept = tracking.filter((t) => chosen.includes(t.id))
  const reports = kept.filter(isReport).flatMap((t) => t.lines)
  const line = (label: string, group: HealthPoint['group']) => {
    const value = picked.filter((p) => p.group === group).map((p) => p.label)
    return value.length ? [{ label, value: value.join('; ') }] : []
  }
  return {
    facts: [
      ...line('Conditions', 'conditions'),
      ...line('Medicines', 'medicines'),
      ...line('Allergies', 'allergies'),
      ...line('Pregnancy', 'about'),
      ...kept.filter((t) => !isReport(t)).map((t) => ({ label: t.title, value: t.lines.join('\n'), long: true })),
      ...(reports.length ? [{ label: REPORTS_TITLE, value: reports.join('\n'), long: true }] : []),
    ],
    questions: topics.filter((t) => t.points.every((id) => picked.some((p) => p.id === id))).map((t) => t.ask),
  }
}

export function briefToText(brief: Brief, analysis: Analysis, profile: ProfilePart): string {
  return [
    'PRE-VISIT TELEMETRY BRIEF',
    `Created ${brief.created}`,
    '',
    ...brief.facts.map((f) => `${f.label}: ${f.value}`),
    ...(profile.facts.length
      ? ['', 'From my health profile (my own answers):', ...profile.facts.map((f) => `${f.label}: ${f.long ? '\n' : ''}${f.value}`)]
      : []),
    '',
    `Red flags: ${brief.flagStatus}`,
    ...brief.gaps,
    ...analysis.red_flags.map((f) => `- [${f.level.toUpperCase()}] ${f.title}. ${f.guidance}`),
    `Suggested action: ${analysis.triage.headline}. ${analysis.triage.action}`,
    '',
    'Questions for the doctor:',
    ...[...analysis.questions, ...profile.questions].map((q, i) => `${i + 1}. ${q}`),
    '',
    analysis.disclaimer,
  ].join('\n')
}
