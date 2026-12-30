import type { Analysis, Entry, ParseResponse, RegionsResponse, Suggested } from './types'

// Empty by default: the Vite proxy (dev) or FastAPI itself (production) serves /api.
const BASE = import.meta.env.VITE_API_BASE ?? ''

async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  })
  if (!res.ok) throw new Error(`${path} failed with status ${res.status}`)
  return res.json() as Promise<T>
}

export const fetchRegions = () => request<RegionsResponse>('/regions')

export const analyze = (regionId: string, entry: Entry, unconfirmed: Suggested | null, signal: AbortSignal) =>
  request<Analysis>('/analyze', { region_id: regionId, ...entry, unconfirmed }, signal)

/** `useAI` only after the person agreed to send this text to the AI service. */
export const parseSymptoms = (text: string, useAI: boolean, signal: AbortSignal, quick = false) =>
  request<ParseResponse>('/parse-symptoms', { text, use_ai: useAI, quick }, signal)
