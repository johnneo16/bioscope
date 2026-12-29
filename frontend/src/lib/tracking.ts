import { durationLabel, onsetLabel, sensationLabel } from './labels'
import { placeName } from './sides'
import type { Course, Measurement, ProfileCatalog, Reading, RegionsResponse, SavedCheck, Tracking, TriageLevel } from './types'

const pad = (n: number) => String(n).padStart(2, '0')

/** Days and times are the person's own, without a time zone, as they would write them down. */
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const isoMinute = (d = new Date()) => `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`

/** A day read at noon stays the same day in every time zone. */
const asDate = (iso: string) => new Date(iso.length > 10 ? iso : `${iso}T12:00`)

export const timeOf = (iso: string) => asDate(iso).getTime()

/** The year is left out only while it is this year. */
export const shortDay = (iso: string) => {
  const d = asDate(iso)
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year })
}
export const longDay = (iso: string) =>
  asDate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
export const fullDay = (iso: string) =>
  asDate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
export const clock = (iso: string) =>
  asDate(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export function monthsAgo(months: number, from = new Date()): Date {
  const first = new Date(from.getFullYear(), from.getMonth() - months, 1)
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  first.setDate(Math.min(from.getDate(), last))
  return first
}

// --- symptom checks ------------------------------------------------------------------

type Names = Record<string, string>

/** On an old check "Today" would read as advice for now, so results of the past have their own words. */
export const PAST_RESULT: Record<TriageLevel, string> = {
  routine: 'Routine visit',
  soon: 'See a doctor within days',
  urgent: 'See a doctor the same day',
  emergency: 'Emergency',
}

/** "Cough, fever or chills" */
export const inWords = (items: string[]) => items.map((s, i) => (i ? s[0].toLowerCase() + s.slice(1) : s)).join(', ')

export function checkPlace(check: SavedCheck, graph: RegionsResponse | null): string {
  const region = graph?.regions.find((r) => r.id === check.region_id)
  return region ? placeName(region, check.side) : 'Place not available'
}

export const checkSigns = (check: Pick<SavedCheck, 'sensations' | 'associated'>, names: Names) => [
  ...check.sensations.map(sensationLabel),
  ...check.associated.map((id) => names[id] ?? id),
]

/** "Cough, sharp", or how it started when nothing else was chosen. */
export function checkChoices(check: Omit<SavedCheck, 'id' | 'at' | 'region_id' | 'level' | 'still' | 'gone'>, names: Names) {
  const signs = checkSigns(check, names)
  const all = signs.length ? signs : [onsetLabel(check.onset), durationLabel(check.duration)].filter((x) => x !== null)
  return inWords(all)
}

export const checkStatus = (check: SavedCheck) =>
  check.gone ? `Gone on ${shortDay(check.gone)}` : check.still ? `Still there on ${shortDay(check.still)}` : null

// --- readings ------------------------------------------------------------------------

export const readingValue = (r: Reading) => (r.lower === null ? `${r.value}` : `${r.value} / ${r.lower}`)
export const readingsOf = (readings: Reading[], kind: string) => readings.filter((r) => r.kind === kind)

/** The two units of blood sugar are never mixed or converted. */
export const measurementName = (m: Measurement) => (m.id.startsWith('sugar') ? `${m.label}, ${m.unit}` : m.label)

// --- medicines -----------------------------------------------------------------------

export function courseLine(c: Course): string {
  const last = c.doses.at(-1)!
  const first = c.doses[0]
  if (c.stopped) {
    if (first.start && c.end) return `Taken ${shortDay(first.start)} to ${shortDay(c.end)}`
    return c.end ? `Stopped on ${shortDay(c.end)}` : 'Stopped, date not given'
  }
  const since = last.start ? `since ${shortDay(last.start)}` : `${c.doses.length > 1 ? 'change' : 'start'} date not given`
  const text = last.dose ? `${last.dose}${last.start ? ' ' : ', '}${since}` : since
  return text[0].toUpperCase() + text.slice(1)
}

function medicineChanges(courses: Course[], from: string): string[] {
  const lines: [string, string][] = []
  for (const c of courses) {
    c.doses.forEach((d, i) => {
      const was = c.doses[i - 1]
      const when = d.start ?? (was ? d.noted : null)
      if (!when || when < from) return
      const text = was ? `${c.name}, ${was.dose || 'dose not given'} to ${d.dose || 'dose not given'}` : `started ${[c.name, d.dose].filter(Boolean).join(', ')}`
      lines.push([when, d.start ? `${fullDay(when)}: ${text}` : `Date not given: ${text}`])
    })
    const end = c.end ?? c.stopped
    if (end && end >= from)
      lines.push([end, `${c.end ? fullDay(end) : 'Date not given'}: stopped ${[c.name, c.doses.at(-1)!.dose].filter(Boolean).join(', ')}`])
  }
  return lines.sort(([a], [b]) => b.localeCompare(a)).map(([, text]) => text)
}

// --- the doctor's brief --------------------------------------------------------------

const NEWEST = 10

export interface TrackingChoice {
  id: string
  /** What the person ticks. */
  label: string
  /** What the doctor reads, one line each. */
  title: string
  lines: string[]
}

/** What may go into the brief. The check on screen is left out, because the brief is about it. */
export function trackingChoices(
  tracking: Tracking,
  graph: RegionsResponse | null,
  catalog: ProfileCatalog | null,
  current: { region?: string; check?: string },
): TrackingChoice[] {
  const year = isoDay(monthsAgo(12))
  const quarter = isoDay(monthsAgo(3))
  const names = graph?.associated_symptoms ?? {}
  const places = new Map<string, SavedCheck[]>()
  for (const c of tracking.checks.toReversed())
    if (c.id !== current.check && c.at >= year) places.set(c.region_id, [...(places.get(c.region_id) ?? []), c])

  const checks = [...places]
    .sort(([a], [b]) => Number(b === current.region) - Number(a === current.region))
    .flatMap(([id, list]) => {
      const name = graph?.regions.find((r) => r.id === id)?.name
      if (!name) return []
      const since = shortDay(list.at(-1)!.at)
      return {
        id: `checks:${id}`,
        label: `${name}: ${list.length === 1 ? `1 check on ${since}` : `${list.length} checks since ${since}`}`,
        title: `${name}, earlier checks`,
        lines: list.map((c) =>
          [
            `${fullDay(c.at)}: ${[c.side && c.side !== 'both' ? checkPlace(c, graph) : '', checkChoices(c, names)].filter(Boolean).join(', ')}`,
            `App result that day: ${PAST_RESULT[c.level]}`,
            checkStatus(c),
          ]
            .filter(Boolean)
            .join('. '),
        ),
      }
    })

  const readings = (catalog?.measurements ?? []).flatMap((m) => {
    const list = readingsOf(tracking.readings, m.id).filter((r) => r.at >= quarter)
    if (!list.length) return []
    const newest = list.slice(-NEWEST).reverse()
    return {
      id: `readings:${m.id}`,
      label: `${measurementName(m)}: last 3 months`,
      title: `${m.label}, last 3 months`,
      lines: [
        ...(list.length > NEWEST ? [`The ${NEWEST} newest of ${list.length} readings`] : []),
        ...newest.map((r) => `${fullDay(r.at)}, ${clock(r.at)}: ${`${readingValue(r)} ${m.unit}`.replaceAll(' ', '\u00a0')}`),
      ],
    }
  })

  const changes = medicineChanges(tracking.medicines, year)
  return [
    ...checks,
    ...readings,
    ...(changes.length
      ? [{ id: 'medicine_changes', label: 'Medicine changes: last 12 months', title: 'Medicine changes, last 12 months', lines: changes }]
      : []),
  ]
}
