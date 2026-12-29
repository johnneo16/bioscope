import { fullDay, type TrackingChoice } from './tracking'
import type { ProfileCatalog, Report } from './types'

export const MAX_FILE = 25 * 2 ** 20
export const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/jpeg,image/png,image/webp,image/heic'

const MIME = {
  pdf: 'application/pdf',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
}

export const asBlob = (report: Report, bytes: ArrayBuffer) => new Blob([bytes], { type: MIME[report.type] })
export const fileName = (report: Report) =>
  `${[report.day, report.title].filter(Boolean).join(' ').replace(/[/:\\]/g, ' ')}.${report.type === 'jpeg' ? 'jpg' : report.type}`

export const sizeLabel = (size: number) =>
  size >= 2 ** 20 ? `${(size / 2 ** 20).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`
export const typeLabel = (report: Report) => ({ heic: 'HEIC photo', webp: 'WebP', pdf: 'PDF', png: 'PNG', jpeg: 'JPEG' })[report.type]

export const kindLabel = (id: string, catalog: ProfileCatalog | null) =>
  catalog?.report_kinds.find((k) => k.id === id)?.label ?? 'Other'

/** The newest report first. Without a date on it, the day it was added has to do. */
export const newestFirst = (reports: Report[]) =>
  reports.toReversed().sort((a, b) => (b.day ?? b.added).localeCompare(a.day ?? a.added))

export const REPORTS_TITLE = 'Reports I can bring'
export const isReport = (choice: { id: string }) => choice.id.startsWith('report:')

/** Only the name of a report can go into the brief, never what is in it. */
export const reportChoices = (reports: Report[], catalog: ProfileCatalog | null): TrackingChoice[] =>
  newestFirst(reports).map((r) => {
    const when = r.day ? fullDay(r.day) : 'Date not given'
    return {
      id: `report:${r.id}`,
      label: `${r.title}, ${r.day ? when : 'date not given'}`,
      title: REPORTS_TITLE,
      lines: [`${when}: ${r.title} (${kindLabel(r.kind, catalog)})`],
    }
  })

export function saveCopy(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}
