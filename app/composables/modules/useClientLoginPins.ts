import { useCallback, useRef, useState } from 'react';
import { ClientPinRow, IppisPinSearchRow, PageMeta, clientLoginPins_api } from '@/app/api_factory/modules/clientLoginPins';
import { ApiResult, serverMessage } from '@/app/lib/login-pin';

const EMPTY_META: PageMeta = { total: 0, page: 1, limit: 10, totalPages: 1 };

/**
 * A paginated list that keeps what it shows while it refetches, and ignores answers that come
 * back after a newer request (fast typing in a search box).
 * `loaded` stays false until the first answer, so the screen knows when to draw a skeleton.
 */
function usePagedList<T, P>(fetcher: (params: P) => Promise<unknown>) {
 const [rows, setRows] = useState<T[]>([]);
 const [meta, setMeta] = useState<PageMeta>(EMPTY_META);
 const [loading, setLoading] = useState(false);
 const [loaded, setLoaded] = useState(false);
 const [error, setError] = useState(false);
 const latest = useRef(0);

 const fetchPage = useCallback(async (params: P) => {
  const request = ++latest.current;
  setLoading(true);
  setError(false);
  const res = (await fetcher(params)) as ApiResult<{ data?: T[]; meta?: PageMeta }>;
  if (request !== latest.current) return;
  setLoading(false);
  if (res?.type === 'ERROR') {
   setError(true);
   return;
  }
  setRows(Array.isArray(res.data?.data) ? res.data.data : []);
  setMeta(res.data?.meta ?? EMPTY_META);
  setLoaded(true);
 }, [fetcher]);

 /** Back to "nothing searched yet", e.g. when the search box is cleared. */
 const reset = useCallback(() => {
  latest.current++;
  setRows([]);
  setMeta(EMPTY_META);
  setLoading(false);
  setLoaded(false);
  setError(false);
 }, []);

 return { rows, meta, loading, loaded, error, fetchPage, reset };
}

/** IPPIS records matching a search, with their client and PIN state. */
export const useIppisPinSearch = () =>
 usePagedList<IppisPinSearchRow, { q: string; page?: number; limit?: number }>(clientLoginPins_api.searchIppis);

/** Clients who have a login PIN. */
export const useClientPinList = () =>
 usePagedList<ClientPinRow, { status?: 'enabled' | 'disabled'; q?: string; page?: number; limit?: number }>(clientLoginPins_api.list);

export type PinActionResult = { ok: true } | { ok: false; message: string };

/**
 * PIN requests. Set-up, change and re-enable go to a second admin; disable is immediate.
 * Each resolves to ok or the server's message, so forms can show it inline. Lists refresh by
 * themselves: the API layer announces every successful save (useDataVersion).
 */
export const useClientPinActions = () => {
 const [saving, setSaving] = useState(false);

 const run = useCallback(async (call: () => Promise<unknown>, fallback: string): Promise<PinActionResult> => {
  setSaving(true);
  try {
   const res = (await call()) as ApiResult<{ message?: unknown }>;
   return res?.type === 'ERROR' ? { ok: false, message: serverMessage(res, fallback) } : { ok: true };
  } finally {
   setSaving(false);
  }
 }, []);

 const setUpPin = useCallback((ippisRecordId: string, pin: string) =>
  run(() => clientLoginPins_api.setUp(ippisRecordId, pin), "Couldn't send the PIN for approval."), [run]);

 const changePin = useCallback((clientId: string, pin: string) =>
  run(() => clientLoginPins_api.changePin(clientId, pin), "Couldn't send the PIN change for approval."), [run]);

 const enablePin = useCallback((clientId: string) =>
  run(() => clientLoginPins_api.enable(clientId), "Couldn't send the re-enable for approval."), [run]);

 const disablePin = useCallback((clientId: string, reason: string) =>
  run(() => clientLoginPins_api.disable(clientId, reason), "Couldn't disable the PIN."), [run]);

 return { saving, setUpPin, changePin, enablePin, disablePin };
};
