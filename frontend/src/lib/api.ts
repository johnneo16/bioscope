import type { Analysis, Entry, ParseResponse, RegionsResponse } from './types'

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

export const analyze = (regionId: string, entry: Entry, signal: AbortSignal) =>
  request<Analysis>('/analyze', { region_id: regionId, ...entry }, signal)

export const parseSymptoms = (text: string) => request<ParseResponse>('/parse-symptoms', { text })
