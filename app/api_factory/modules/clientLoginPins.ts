import type { AxiosRequestConfig } from 'axios';
import { GATEWAY_ENDPOINT_WITH_AUTH } from '../axios.config';

export interface PinActor {
 id: string;
 fullName: string;
}

/** What the back office may see of a client's login PIN. Never the PIN itself. */
export interface LoginPinState {
 enabled: boolean;
 pinSetAt: string;
 lockedUntil: string | null;
 lastUsedAt: string | null;
 disabledAt: string | null;
 disabledReason: string | null;
 requestedBy: PinActor | null;
 approvedBy: PinActor | null;
 disabledBy: PinActor | null;
}

export interface PendingPinApproval {
 id: string;
 title: string;
}

/** One IPPIS record from the search, with the client on it (if any) and its PIN state. */
export interface IppisPinSearchRow {
 ippisRecordId: string;
 /** The IPPIS number. */
 staffId: string;
 employeeName: string;
 agency: string | null;
 employeeStatus: string | null;
 phone: string | null;
 client: { id: string; status: string; onboardingStep: string | null; onboardingBypassed: boolean } | null;
 loginPin: LoginPinState | null;
 pendingApproval: PendingPinApproval | null;
 /** Why a PIN can't be set up for this record, e.g. no valid phone. */
 blockedReason: string | null;
}

/** A client who has a login PIN. */
export interface ClientPinRow {
 clientId: string;
 phone: string;
 clientStatus: string;
 employeeName: string | null;
 agency: string | null;
 staffId: string | null;
 ippisRecordId: string | null;
 onboardingBypassed: boolean;
 loginPin: LoginPinState;
 pendingApproval: PendingPinApproval | null;
}

export interface PageMeta {
 total: number;
 page: number;
 limit: number;
 totalPages: number;
}

export interface Paginated<T> {
 data: T[];
 meta: PageMeta;
}

/** Answer to every request that goes to a second admin. */
export interface PinApprovalSent {
 pendingApproval: true;
 approvalId: string;
 status: 'PENDING';
}

const BASE = '/admin/client-login-pins';
// PIN and reason forms show the server's message inline, so the global toast is skipped for them.
const INLINE_ERRORS = { skipToast: true } as AxiosRequestConfig;

export const clientLoginPins_api = {
 searchIppis: (params: { q: string; page?: number; limit?: number }) => {
  return GATEWAY_ENDPOINT_WITH_AUTH.get(`${BASE}/ippis-search`, { params });
 },
 list: (params: { status?: 'enabled' | 'disabled'; q?: string; page?: number; limit?: number } = {}) => {
  return GATEWAY_ENDPOINT_WITH_AUTH.get(BASE, { params });
 },
 /** Sent for approval. The PIN travels only in the request body. */
 setUp: (ippisRecordId: string, pin: string) => {
  return GATEWAY_ENDPOINT_WITH_AUTH.post(BASE, { ippisRecordId, pin }, INLINE_ERRORS);
 },
 /** Sent for approval; on approval the client is signed out everywhere. */
 changePin: (clientId: string, pin: string) => {
  return GATEWAY_ENDPOINT_WITH_AUTH.post(`${BASE}/${encodeURIComponent(clientId)}/change-pin`, { pin }, INLINE_ERRORS);
 },
 /** Sent for approval. */
 enable: (clientId: string) => {
  return GATEWAY_ENDPOINT_WITH_AUTH.post(`${BASE}/${encodeURIComponent(clientId)}/enable`);
 },
 /** Immediate: signs the client out and sends them back to SMS code sign-in. */
 disable: (clientId: string, reason: string) => {
  return GATEWAY_ENDPOINT_WITH_AUTH.post(`${BASE}/${encodeURIComponent(clientId)}/disable`, { reason }, INLINE_ERRORS);
 },
};
