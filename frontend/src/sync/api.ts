import type { ServerInspection, SyncRequest, SyncResponse } from '../types';

export type ApiErrorKind = 'network' | 'timeout' | 'server' | 'client';

export class ApiError extends Error {
  constructor(
    message: string,
    public kind: ApiErrorKind,
    public status?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Should the request be retried later? 4xx means the request itself is wrong, so retrying won't help. */
export function isTransient(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true; // unknown failure: be safe and retry
  if (err.kind === 'client') return err.status === 408 || err.status === 429;
  return true;
}

export interface SyncApi {
  sync(req: SyncRequest): Promise<SyncResponse>;
}

export interface ChaosSettings {
  fail_rate: number;
  lose_response_rate: number;
  delay_ms: number;
}

// Set VITE_API_URL to the backend's URL (e.g. https://inspection-api.vercel.app).
// Falls back to the local dev server.
export const API_URL: string = ((import.meta.env?.VITE_API_URL as string | undefined) ?? 'http://localhost:8000').replace(/\/+$/, '');

async function request<T>(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw new ApiError('The server took too long to respond.', 'timeout');
    throw new ApiError("Can't reach the server.", 'network');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (typeof body?.detail === 'string') detail = body.detail;
    } catch {
      /* body was not JSON */
    }
    throw new ApiError(detail, res.status >= 500 ? 'server' : 'client', res.status);
  }
  return (await res.json()) as T;
}

export function createApi(baseUrl = API_URL, fetchImpl: typeof fetch = (...a) => fetch(...a), timeoutMs = 30_000) {
  const json = { 'Content-Type': 'application/json' };
  return {
    sync: (req: SyncRequest) =>
      request<SyncResponse>(`${baseUrl}/sync`, { method: 'POST', headers: json, body: JSON.stringify(req) }, fetchImpl, timeoutMs),

    // --- demo helpers (backend debug endpoints) ---
    getChaos: () => request<ChaosSettings>(`${baseUrl}/debug/chaos`, { method: 'GET' }, fetchImpl, timeoutMs),
    setChaos: (s: ChaosSettings) =>
      request<ChaosSettings>(`${baseUrl}/debug/chaos`, { method: 'PUT', headers: json, body: JSON.stringify(s) }, fetchImpl, timeoutMs),
    officeEdit: (id: string) =>
      request<ServerInspection>(`${baseUrl}/debug/inspections/${encodeURIComponent(id)}/office-edit`, { method: 'POST' }, fetchImpl, timeoutMs),
  };
}

export type Api = ReturnType<typeof createApi>;
