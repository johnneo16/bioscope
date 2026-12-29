import type { Answers, CourseInput, Entry, OpenedProfile, Profile, ProfileCatalog, Reading, ReportInput, Suggested, Topic } from './types'

const BASE = import.meta.env.VITE_API_BASE ?? ''

/** `code` is a fixed word from the API, or "offline". */
export class ProfileFailure extends Error {
  constructor(public code: string) {
    super(code)
  }
}

async function send(method: string, path: string, init: RequestInit, token?: string): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`${BASE}/api/profiles${path}`, {
      method,
      cache: 'no-store',
      ...init,
      headers: { ...init.headers, ...(token && { Authorization: `Bearer ${token}` }) },
    })
  } catch {
    throw new ProfileFailure('offline')
  }
  if (!res.ok) {
    const detail = await res.json().then(
      (d: { detail?: unknown }) => d.detail,
      () => null,
    )
    throw new ProfileFailure(typeof detail === 'string' ? detail : res.status === 422 ? 'invalid' : 'offline')
  }
  return res
}

async function call<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const json = body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  const res = await send(method, path, json, token)
  return (res.status === 204 ? undefined : await res.json()) as T
}

/** The bytes of a stored file, still without a type. */
async function bytes(path: string, token: string): Promise<ArrayBuffer> {
  const res = await send('GET', path, {}, token)
  return res.arrayBuffer().catch(() => {
    throw new ProfileFailure('offline')
  })
}

export const profileApi = {
  status: () => call<{ any: boolean; catalog: ProfileCatalog }>('GET', '/status'),
  create: (name: string, password: string) =>
    call<OpenedProfile>('POST', '', { name, password, adult: true }),
  unlock: (name: string, password: string) => call<OpenedProfile>('POST', '/unlock', { name, password }),
  recover: (name: string, code: string, password: string) =>
    call<OpenedProfile>('POST', '/recover', { name, code, password }),
  lock: (token: string) => call<void>('POST', '/lock', undefined, token),
  touch: (token: string) => call<void>('POST', '/me/touch', undefined, token),
  get: (token: string) => call<Profile>('GET', '/me', undefined, token),
  save: (token: string, body: { answers: Answers; step: number; done: boolean; revision: number }) =>
    call<Profile>('PUT', '/me', body, token),
  related: (token: string, region_id: string, { sensations, associated }: Pick<Entry, 'sensations' | 'associated'>) =>
    call<{ topics: Topic[] }>('POST', '/me/related', { region_id, sensations, associated }, token),
  addCheck: (token: string, region_id: string, entry: Entry, unconfirmed: Suggested | null, replaces: string | null) =>
    call<Profile>('POST', '/me/checks', { entry: { region_id, ...entry, unconfirmed }, replaces }, token),
  setCheck: (token: string, id: string, body: { still?: boolean; gone?: string | null }) =>
    call<Profile>('PUT', `/me/checks/${id}`, body, token),
  addReading: (token: string, body: Omit<Reading, 'id'>) => call<Profile>('POST', '/me/readings', body, token),
  addMedicine: (token: string, body: CourseInput) => call<Profile>('POST', '/me/medicines', body, token),
  setMedicine: (token: string, id: string, body: CourseInput) =>
    call<Profile>('PUT', `/me/medicines/${id}`, body, token),
  removeItem: (token: string, kind: 'checks' | 'readings' | 'medicines', id: string) =>
    call<Profile>('DELETE', `/me/${kind}/${id}`, undefined, token),
  addReport: async (token: string, file: File, about: ReportInput): Promise<Profile> => {
    // A header, because an address with the title in it would end up in logs.
    const headers = { 'Content-Type': 'application/octet-stream', 'X-Report': encodeURIComponent(JSON.stringify(about)) }
    return (await send('POST', '/me/reports', { headers, body: file }, token)).json()
  },
  setReport: (token: string, id: string, about: ReportInput) => call<Profile>('PUT', `/me/reports/${id}`, about, token),
  removeReport: (token: string, id: string) => call<Profile>('DELETE', `/me/reports/${id}`, undefined, token),
  report: (token: string, id: string) => bytes(`/me/reports/${id}`, token),
  allReports: (token: string) => bytes('/me/reports', token),
  newCode: (token: string, password: string) =>
    call<{ recovery_code: string }>('POST', '/me/recovery-code', { password }, token),
  remove: (token: string, password: string) => call<void>('POST', '/me/delete', { password }, token),
}

const MESSAGES: Record<string, string> = {
  offline: 'The BioScope service is not answering. Check that it is running, then try again.',
  wrong: 'That did not match. Check the name and what you typed.',
  wait: 'Too many wrong tries. Wait 30 seconds, then try again.',
  name_taken: 'A profile with this name already exists on this Mac. Use another name, or unlock it.',
  damaged: 'This profile file is damaged and cannot be opened.',
  only_on_this_computer: 'Profiles open only on the Mac that keeps them. Use the localhost address.',
  gone: 'This entry was already removed in another window.',
  full: 'There is no room for more entries. Remove some old ones first.',
  twice: 'This medicine with this dose is already on your list.',
  dates: 'That date is before the day of the check.',
  unfinished: 'This check is not finished, so it cannot be saved yet.',
  unsaved: 'An earlier change is not saved yet. Try again.',
  file_type: 'BioScope can keep PDF, JPEG, PNG, WebP and HEIC files. This is a different kind of file.',
  file_size: 'This file is larger than 25 MB.',
  file_damaged: 'This file is missing or was changed outside BioScope, so it cannot be opened.',
  disk: 'The file could not be written. Check that this Mac has free space, then try again.',
  invalid: 'Something here cannot be saved. Check what you typed.',
}

export const messageFor = (error: unknown) =>
  MESSAGES[error instanceof ProfileFailure ? error.code : 'offline'] ?? MESSAGES.offline
