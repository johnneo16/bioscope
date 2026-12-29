import type { Answers, Entry, OpenedProfile, Profile, ProfileCatalog, Topic } from './types'

const BASE = import.meta.env.VITE_API_BASE ?? ''

/** `code` is a fixed word from the API, or "offline". */
export class ProfileFailure extends Error {
  constructor(public code: string) {
    super(code)
  }
}

async function call<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE}/api/profiles${path}`, {
      method,
      cache: 'no-store',
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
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
  return (res.status === 204 ? undefined : await res.json()) as T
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
  invalid: 'Something here cannot be saved. Check what you typed.',
}

export const messageFor = (error: unknown) =>
  MESSAGES[error instanceof ProfileFailure ? error.code : 'offline'] ?? MESSAGES.offline
