import { ChevronRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { messageFor, profileApi, ProfileFailure } from '../../lib/profileApi'
import {
  ACCEPT,
  asBlob,
  fileName,
  kindLabel,
  MAX_FILE,
  newestFirst,
  saveCopy,
  sizeLabel,
  typeLabel,
} from '../../lib/reports'
import { isoDay, longDay, shortDay } from '../../lib/tracking'
import type { Report } from '../../lib/types'
import { profileToken, useProfile } from '../../profile'
import { Field, Problem, RemoveEntry, Row, Screen, useSubmit } from './parts'

type Sub = { at: 'list' } | { at: 'add' } | { at: 'one' | 'edit'; id: string }

export function Reports() {
  const reports = useProfile((s) => s.profile?.reports) ?? []
  const [sub, setSub] = useState<Sub>({ at: 'list' })
  const list = () => setSub({ at: 'list' })
  if (sub.at === 'add') return <ReportForm onDone={list} />
  const report = sub.at === 'list' ? undefined : reports.find((r) => r.id === sub.id)
  if (report && sub.at === 'edit')
    return <ReportForm report={report} onDone={() => setSub({ at: 'one', id: report.id })} />
  if (report)
    return <OneReport report={report} onBack={list} onEdit={() => setSub({ at: 'edit', id: report.id })} />
  return <AllReports reports={reports} onAdd={() => setSub({ at: 'add' })} onOpen={(id) => setSub({ at: 'one', id })} />
}

function AllReports({
  reports,
  onAdd,
  onOpen,
}: {
  reports: Report[]
  onAdd: () => void
  onOpen: (id: string) => void
}) {
  const catalog = useProfile((s) => s.catalog)
  return (
    <Screen
      label="Your reports and files"
      foot={
        <button type="button" className="main-action flex-1" onClick={onAdd}>
          Add a file
        </button>
      }
    >
      <h1 className="panel-title">Your reports and files</h1>
      <p className="panel-intro">Encrypted on this Mac. BioScope keeps them but does not read or explain them.</p>
      {!reports.length && (
        <p className="mt-4 text-[14px] leading-snug">
          No files yet. Add test results, scans or letters, so you have them ready for a visit.
        </p>
      )}
      <ul className="mt-2">
        {newestFirst(reports).map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onOpen(r.id)}
              className="flex w-full items-center gap-3 border-b border-[#1f2124] py-2.5 text-left hover:bg-signal/5"
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3 text-[14px]">
                  <span className="min-w-0 font-semibold break-words">{r.title}</span>
                  <span className="shrink-0 text-soft tabular-nums">{r.day ? shortDay(r.day) : 'No date'}</span>
                </span>
                <span className="mt-0.5 block text-[13px] text-soft">
                  {kindLabel(r.kind, catalog)}, {typeLabel(r)}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-soft" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </Screen>
  )
}

/** Fetches a file, and locks the page if the profile was locked meanwhile. */
async function load(report: Report): Promise<Blob> {
  try {
    return asBlob(report, await profileApi.report(profileToken(), report.id))
  } catch (error) {
    if (error instanceof ProfileFailure && error.code === 'locked') useProfile.getState().forget('Your profile was locked.')
    throw error
  }
}

function OneReport({ report, onBack, onEdit }: { report: Report; onBack: () => void; onEdit: () => void }) {
  const catalog = useProfile((s) => s.catalog)
  const { track } = useProfile.getState()
  const [viewing, setViewing] = useState(false)
  const copy = useSubmit(async () => {
    const blob = await load(report)
    if (useProfile.getState().profile) saveCopy(blob, fileName(report))
  }, messageFor)
  const rows = [
    ['Kind', kindLabel(report.kind, catalog)],
    ['Date on the report', report.day ? longDay(report.day) : 'Not given'],
    ['Added', longDay(report.added)],
    ['File', `${typeLabel(report)}, ${sizeLabel(report.size)}`],
  ]
  return (
    <Screen
      label={report.title}
      foot={
        <>
          <button type="button" className="text-action" onClick={onBack}>
            Back
          </button>
          <button type="button" className="main-action ml-auto" onClick={() => setViewing(true)}>
            Open file
          </button>
        </>
      }
    >
      <h1 className="panel-title break-words">{report.title}</h1>
      <div className="mt-3">
        {rows.map(([label, value]) => (
          <Row key={label} action={<span className="text-soft">{value}</span>}>
            {label}
          </Row>
        ))}
      </div>
      <p className="mt-4 text-[13px] leading-snug text-soft">
        Ask your doctor what this report means. BioScope does not use it for topics or results.
      </p>
      <div className="mt-4 flex flex-col items-start">
        <button type="button" className="text-action" onClick={onEdit}>
          Change name, kind or date
        </button>
        <button type="button" className="text-action" disabled={copy.busy} onClick={() => void copy.submit()}>
          Save a copy (not encrypted)
        </button>
      </div>
      <Problem>{copy.error}</Problem>
      <RemoveEntry
        text="Delete this file"
        what="this file"
        question="Delete it from this Mac?"
        run={() => track((by) => profileApi.removeReport(by, report.id))}
      />
      {viewing && <Viewer report={report} onClose={() => setViewing(false)} />}
    </Screen>
  )
}

/** Shows a file on the whole screen. Locking the profile removes it with everything else. */
function Viewer({ report, onClose }: { report: Report; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const el = dialog.current
    if (el && !el.open) el.showModal()
    let made: string | null = null
    let gone = false
    load(report).then(
      (blob) => {
        if (gone) return
        made = URL.createObjectURL(blob)
        setUrl(made)
      },
      (failure: unknown) => !gone && setError(messageFor(failure)),
    )
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [report])
  return (
    <dialog ref={dialog} className="viewer" aria-label={report.title} onClose={onClose}>
      <header className="flex h-13 shrink-0 items-center justify-between gap-4 border-b border-hairline pr-2 pl-4">
        <h2 className="truncate text-[14px] font-semibold">{report.title}</h2>
        <button
          type="button"
          autoFocus
          aria-label="Close file"
          onClick={() => dialog.current?.close()}
          className="grid size-11 shrink-0 place-items-center text-soft hover:text-ink"
        >
          <X className="size-4" aria-hidden />
        </button>
      </header>
      <div className="viewer-body">
        {error ? (
          <p role="alert" className="m-auto max-w-sm p-6 text-[14px] leading-snug">
            {error}
          </p>
        ) : !url ? (
          <p className="m-auto text-[14px] text-soft">Opening</p>
        ) : report.type === 'pdf' ? (
          // Without the browser's own bar: in Chrome it offers to upload the file to Google Drive.
          <iframe src={`${url}#toolbar=0&navpanes=0&view=FitH`} title={report.title} />
        ) : (
          <img
            src={url}
            alt={report.title}
            onError={() => setError('This browser cannot show this picture. Close it and use “Save a copy” to open it in Preview.')}
          />
        )}
      </div>
    </dialog>
  )
}

/** Adds a file, or corrects what is written about one. */
function ReportForm({ report, onDone }: { report?: Report; onDone: () => void }) {
  const kinds = useProfile((s) => s.catalog?.report_kinds) ?? []
  const { track } = useProfile.getState()
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState(report?.title ?? '')
  const [kind, setKind] = useState<string | null>(report?.kind ?? null)
  const [day, setDay] = useState(report?.day ?? '')
  const { busy, error, setError, submit } = useSubmit(async () => {
    if (!report && !file) return setError('Choose a file.')
    if (file && file.size > MAX_FILE) return setError(messageFor(new ProfileFailure('file_size')))
    if (!title.trim()) return setError('Type a name for the file.')
    if (!kind) return setError('Choose what it is.')
    if (day > isoDay()) return setError('This day is in the future.')
    const about = { title: title.trim(), kind, day: day || null }
    await track((by) => (file ? profileApi.addReport(by, file, about) : profileApi.setReport(by, report!.id, about)))
    if (useProfile.getState().profile) onDone()
  }, messageFor)
  const heading = report ? 'Change details' : 'Add a file'
  return (
    <form onSubmit={submit} noValidate className="contents">
      <Screen
        label={heading}
        foot={
          <>
            <button type="button" className="text-action" onClick={onDone}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="main-action ml-auto">
              {busy ? 'Saving' : report ? 'Save change' : 'Save file'}
            </button>
          </>
        }
      >
        <h1 className="panel-title">{heading}</h1>
        {!report && (
          <label className="file-pick">
            <input
              type="file"
              accept={ACCEPT}
              aria-label="Choose a file"
              onChange={(e) => {
                const next = e.target.files?.[0]
                if (!next) return
                setFile(next)
                setError(next.size > MAX_FILE ? messageFor(new ProfileFailure('file_size')) : null)
                if (!title.trim() || title === nameOf(file)) setTitle(nameOf(next))
              }}
            />
            <span className="max-w-full truncate text-[14px] font-medium">{file ? file.name : 'Choose a file or drop it here'}</span>
            <span className="mt-1 text-[13px] text-soft">
              {file ? `${sizeLabel(file.size)}. Choose again to change it.` : 'PDF or photo, up to 25 MB'}
            </span>
          </label>
        )}
        <Field
          label="Name"
          autoComplete="off"
          maxLength={80}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value)
            setError(null)
          }}
        />
        <h2 id="report-kind" className="mt-6 text-[14px] font-medium">
          What is it?
        </h2>
        <div role="group" aria-labelledby="report-kind" className="mt-2 grid grid-cols-2 gap-2">
          {kinds.map((k) => (
            <button
              key={k.id}
              type="button"
              className="pick"
              aria-pressed={k.id === kind}
              onClick={() => {
                setKind(k.id)
                setError(null)
              }}
            >
              {k.label}
            </button>
          ))}
        </div>
        <Field
          label="Date on the report"
          type="date"
          max={isoDay()}
          hint="Leave it empty if you do not know."
          value={day}
          onChange={(e) => {
            setDay(e.target.value)
            setError(null)
          }}
        />
        <Problem>{error}</Problem>
      </Screen>
    </form>
  )
}

/** The file name without its ending, as a first idea for the name. */
const nameOf = (file: File | null) =>
  file ? file.name.replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ').trim().slice(0, 80) : ''
