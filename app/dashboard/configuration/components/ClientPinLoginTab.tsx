"use client";

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Eye, EyeOff, Info, KeyRound, Search } from 'lucide-react';
import ButtonLoader from '@/app/components/ui/ButtonLoader';
import EmptyState from '@/app/components/ui/EmptyState';
import Pagination from '@/app/components/ui/Pagination';
import { TableSkeleton } from '@/app/components/ui/Skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/app/components/ui/Select';
import { useAdminPermissions } from '@/app/composables/useAdminPermissions';
import { useConfirm } from '@/app/composables/useConfirm';
import { useDataVersion } from '@/app/composables/useDataVersion';
import { useToast } from '@/app/composables/useToast';
import { useClientPinActions, useClientPinList, useIppisPinSearch } from '@/app/composables/modules/useClientLoginPins';
import type { ClientPinRow, IppisPinSearchRow, LoginPinState, PendingPinApproval } from '@/app/api_factory/modules/clientLoginPins';
import { LOGIN_PIN_LENGTH, cleanPinInput, isGuessablePin, pinProblem } from '@/app/lib/login-pin';

const TH = 'px-4 py-3 text-left text-xs font-semibold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider';
const SEARCH_INPUT = 'w-full pl-9 pr-4 py-2 border rounded-lg text-sm bg-card border-border outline-none focus:ring-1 focus:ring-emerald-200 focus:border-emerald-400';
const INPUT = 'w-full px-4 py-2.5 bg-muted/30 border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#018752]/20 focus:border-[#018752]';
const LABEL = 'block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2';
const BADGE = 'inline-flex items-center px-2.5 py-1 text-xs rounded-full font-medium whitespace-nowrap';
const ROW_BUTTON = 'h-9 px-3 inline-flex items-center rounded-lg text-xs font-semibold border border-border hover:bg-muted/50 disabled:opacity-50 disabled:cursor-not-allowed';
const SEARCH_MIN = 2;
const REASON_MIN = 3;
const REASON_MAX = 500;

const SEARCH_HEADINGS = ['Name', 'IPPIS No.', 'Agency', 'Phone', 'Client', 'PIN', ''];
const LIST_HEADINGS = ['Client', 'Agency', 'PIN', 'Set up', 'Last used', ''];

type StatusFilter = 'all' | 'enabled' | 'disabled';
type PinTarget =
 | { mode: 'setup'; ippisRecordId: string; name: string; phone: string | null }
 | { mode: 'change'; clientId: string; name: string; phone: string | null };
type DisableTarget = { clientId: string; name: string };

const formatDate = (value: string) =>
 new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** PHONE_VERIFIED → "Phone verified". */
const humanize = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, ' ');

function useDebounced<T>(value: T, delay = 350) {
 const [debounced, setDebounced] = useState(value);
 useEffect(() => {
  const timer = setTimeout(() => setDebounced(value), delay);
  return () => clearTimeout(timer);
 }, [value, delay]);
 return debounced;
}

const isLocked = (pin: LoginPinState) => !!pin.lockedUntil && new Date(pin.lockedUntil).getTime() > Date.now();

function PinBadge({ pin }: { pin: LoginPinState | null }) {
 if (!pin) return <span className={`${BADGE} bg-muted text-muted-foreground`}>None</span>;
 if (!pin.enabled) return <span className={`${BADGE} bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300`}>Disabled</span>;
 if (isLocked(pin)) {
  return <span className={`${BADGE} bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300`}>Locked until {formatDate(pin.lockedUntil!)}</span>;
 }
 return <span className={`${BADGE} bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300`}>Enabled</span>;
}

function WaitingBadge({ approval }: { approval: PendingPinApproval }) {
 return (
  <Link
   href={`/dashboard/approvals/${encodeURIComponent(approval.id)}`}
   title={approval.title}
   className={`${BADGE} bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 underline-offset-2 hover:underline`}
  >
   Waiting for approval
  </Link>
 );
}

function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
 return (
  <EmptyState
   className="min-h-[200px] border-0 rounded-none"
   title={`Couldn't load ${what}`}
   description="Check your connection and try again."
   action={<button type="button" onClick={onRetry} className="h-10 px-4 rounded-lg text-sm font-semibold text-white bg-[#018752] hover:bg-[#017044]">Try again</button>}
  />
 );
}

export default function ClientPinLoginTab() {
 const dataVersion = useDataVersion();
 const { isSuperAdmin, hasPermission } = useAdminPermissions();
 const canRead = isSuperAdmin || hasPermission('client-pins:read');
 const canManage = isSuperAdmin || hasPermission('client-pins:manage');
 const { addToast } = useToast();
 const { confirm } = useConfirm();
 const { enablePin } = useClientPinActions();

 const search = useIppisPinSearch();
 const list = useClientPinList();
 const { fetchPage: fetchSearch, reset: resetSearch } = search;
 const { fetchPage: fetchList } = list;

 // IPPIS search
 const [searchText, setSearchText] = useState('');
 const [searchPage, setSearchPage] = useState(1);
 const [searchLimit, setSearchLimit] = useState(10);
 const searchTerm = useDebounced(searchText.trim());
 const searchActive = searchTerm.length >= SEARCH_MIN;

 // Clients with a PIN
 const [listText, setListText] = useState('');
 const [status, setStatus] = useState<StatusFilter>('all');
 const [listPage, setListPage] = useState(1);
 const [listLimit, setListLimit] = useState(10);
 const listTerm = useDebounced(listText.trim());

 const [pinTarget, setPinTarget] = useState<PinTarget | null>(null);
 const [disableTarget, setDisableTarget] = useState<DisableTarget | null>(null);

 const loadSearch = () => {
  if (searchTerm.length < SEARCH_MIN) resetSearch();
  else fetchSearch({ q: searchTerm, page: searchPage, limit: searchLimit });
 };
 const loadList = () => fetchList({ status: status === 'all' ? undefined : status, q: listTerm || undefined, page: listPage, limit: listLimit });

 useEffect(() => {
  if (canRead) loadSearch();
  // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [canRead, searchTerm, searchPage, searchLimit, dataVersion]);

 useEffect(() => {
  if (canRead) loadList();
  // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [canRead, status, listTerm, listPage, listLimit, dataVersion]);

 const handleReEnable = async (row: ClientPinRow) => {
  const name = row.employeeName || row.phone;
  const ok = await confirm({
   title: 'Re-enable PIN sign-in?',
   message: `${name} will sign in with their existing PIN again, without an SMS code. This goes to a second admin for approval.`,
   confirmText: 'Send for approval',
  });
  if (!ok) return;
  // A refusal is already toasted by the API layer.
  if ((await enablePin(row.clientId)).ok) addToast('Sent for approval', 'success');
 };

 if (!canRead) {
  return <EmptyState title="Access Restricted" description="You do not have permission to view client login PINs." />;
 }

 return (
  <div className="space-y-6">
   <div>
    <h2 className="text-lg font-bold text-foreground">Client PIN login</h2>
    <p className="text-xs text-muted-foreground mt-1">Let a client already on the IPPIS records sign in on the mobile app with their phone number and a 6-digit PIN, without an SMS code.</p>
   </div>

   <div className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-4 text-sm text-amber-900 dark:text-amber-200">
    <Info className="w-5 h-5 shrink-0 mt-0.5" aria-hidden />
    <div className="space-y-1">
     <p className="font-semibold">Setting up a PIN skips onboarding</p>
     <p className="text-xs">
      Once approved, the client is verified on their IPPIS record alone: no BVN or NIN check and no face match. They can request loans straight away.
      Setting up, changing and re-enabling a PIN each need a second admin&apos;s approval. Disabling a PIN takes effect at once.
     </p>
    </div>
   </div>

   {/* Find a client */}
   <section className="space-y-3" aria-labelledby="pin-search-heading">
    <div>
     <h3 id="pin-search-heading" className="text-sm font-bold text-foreground">Find a client on the IPPIS records</h3>
     <p className="text-xs text-muted-foreground mt-1">Search by name, IPPIS number or phone number.</p>
    </div>
    <div className="relative w-full sm:max-w-md">
     <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden />
     <input
      type="search"
      value={searchText}
      onChange={(e) => { setSearchText(e.target.value); setSearchPage(1); }}
      placeholder="Name, IPPIS number or phone..."
      aria-label="Search IPPIS records"
      className={SEARCH_INPUT}
     />
    </div>

    {!searchActive ? (
     <p className="rounded-xl border border-dashed border-border/60 bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">
      {searchText.trim().length > 0 && searchText.trim().length < SEARCH_MIN ? `Type at least ${SEARCH_MIN} characters.` : 'Results appear here as you type.'}
     </p>
    ) : (
     <div className="bg-card rounded-2xl border border-border overflow-hidden">
      {search.error ? (
       <LoadError what="IPPIS records" onRetry={loadSearch} />
      ) : !search.loaded ? (
       <TableSkeleton columns={SEARCH_HEADINGS.length} rows={4} label="Searching IPPIS records" className="border-0 rounded-none" />
      ) : search.rows.length === 0 ? (
       <EmptyState className="min-h-[200px] border-0 rounded-none" title="No IPPIS records match" description="Check the spelling, or try the IPPIS number or phone number." />
      ) : (
       <div aria-busy={search.loading} className={`motion-safe:transition-opacity ${search.loading ? 'opacity-60' : ''}`}>
        <div className="overflow-x-auto">
         <table className="min-w-full divide-y divide-border">
          <thead className="bg-[#E9F4EE] dark:bg-emerald-950/20">
           <tr>
            {SEARCH_HEADINGS.map((heading, i) => (
             <th key={i} scope="col" aria-label={heading ? undefined : 'Actions'} className={TH}>{heading}</th>
            ))}
           </tr>
          </thead>
          <tbody className="divide-y divide-border">
           {search.rows.map((row) => (
            <SearchRow
             key={row.ippisRecordId}
             row={row}
             canManage={canManage}
             onSetUp={() => setPinTarget({ mode: 'setup', ippisRecordId: row.ippisRecordId, name: row.employeeName, phone: row.phone })}
            />
           ))}
          </tbody>
         </table>
        </div>
        <Pagination totalItems={search.meta.total} currentPage={searchPage} itemsPerPage={searchLimit} onPageChange={setSearchPage} onItemsPerPageChange={setSearchLimit} />
       </div>
      )}
     </div>
    )}
   </section>

   {/* Clients with a PIN */}
   <section className="space-y-3" aria-labelledby="pin-list-heading">
    <div>
     <h3 id="pin-list-heading" className="text-sm font-bold text-foreground">Clients with a PIN</h3>
     <p className="text-xs text-muted-foreground mt-1">Everyone a PIN has been set up for, newest first.</p>
    </div>
    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
     <div className="relative w-full sm:max-w-xs">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden />
      <input
       type="search"
       value={listText}
       onChange={(e) => { setListText(e.target.value); setListPage(1); }}
       placeholder="Name, IPPIS number or phone..."
       aria-label="Search clients with a PIN"
       className={SEARCH_INPUT}
      />
     </div>
     <Select value={status} onValueChange={(value) => { setStatus(value as StatusFilter); setListPage(1); }}>
      <SelectTrigger aria-label="PIN status" className="w-full sm:w-44 h-10 bg-card border-border rounded-lg text-sm"><SelectValue /></SelectTrigger>
      <SelectContent hideSearch>
       <SelectItem value="all">All</SelectItem>
       <SelectItem value="enabled">Enabled</SelectItem>
       <SelectItem value="disabled">Disabled</SelectItem>
      </SelectContent>
     </Select>
    </div>

    <div className="bg-card rounded-2xl border border-border overflow-hidden">
     {list.error ? (
      <LoadError what="clients with a PIN" onRetry={loadList} />
     ) : !list.loaded ? (
      <TableSkeleton columns={LIST_HEADINGS.length} rows={5} label="Loading clients with a PIN" className="border-0 rounded-none" />
     ) : list.rows.length === 0 ? (
      <EmptyState
       className="min-h-[200px] border-0 rounded-none"
       title={listTerm || status !== 'all' ? 'No clients match' : 'No PINs set up yet'}
       description={listTerm || status !== 'all' ? 'Try another search or status.' : 'Find a client above and set up their PIN.'}
      />
     ) : (
      <div aria-busy={list.loading} className={`motion-safe:transition-opacity ${list.loading ? 'opacity-60' : ''}`}>
       <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-border">
         <thead className="bg-[#E9F4EE] dark:bg-emerald-950/20">
          <tr>
           {LIST_HEADINGS.map((heading, i) => (
            <th key={i} scope="col" aria-label={heading ? undefined : 'Actions'} className={TH}>{heading}</th>
           ))}
          </tr>
         </thead>
         <tbody className="divide-y divide-border">
          {list.rows.map((row) => {
           const name = row.employeeName || row.phone;
           return (
            <PinRow
             key={row.clientId}
             row={row}
             canManage={canManage}
             onChange={() => setPinTarget({ mode: 'change', clientId: row.clientId, name, phone: row.phone })}
             onDisable={() => setDisableTarget({ clientId: row.clientId, name })}
             onReEnable={() => handleReEnable(row)}
            />
           );
          })}
         </tbody>
        </table>
       </div>
       <Pagination tabTotal totalItems={list.meta.total} currentPage={listPage} itemsPerPage={listLimit} onPageChange={setListPage} onItemsPerPageChange={setListLimit} />
      </div>
     )}
    </div>
   </section>

   {pinTarget && <PinDialog target={pinTarget} onClose={() => setPinTarget(null)} />}
   {disableTarget && <DisableDialog target={disableTarget} onClose={() => setDisableTarget(null)} />}
  </div>
 );
}

function SearchRow({ row, canManage, onSetUp }: { row: IppisPinSearchRow; canManage: boolean; onSetUp: () => void }) {
 const canSetUp = canManage && !row.loginPin && !row.pendingApproval && !row.blockedReason;
 return (
  <tr className="hover:bg-muted/30 transition-colors align-top">
   <td className="px-4 py-3 text-sm font-medium text-foreground">
    {row.employeeName}
    {row.employeeStatus && <span className="block text-xs font-normal text-muted-foreground">{humanize(row.employeeStatus)}</span>}
   </td>
   <td className="px-4 py-3 whitespace-nowrap text-sm text-foreground">{row.staffId}</td>
   <td className="px-4 py-3 text-sm text-muted-foreground">{row.agency || '—'}</td>
   <td className="px-4 py-3 whitespace-nowrap text-sm text-foreground">{row.phone || '—'}</td>
   <td className="px-4 py-3 text-sm">
    {row.client ? (
     <>
      <span className="block text-foreground">{humanize(row.client.status)}</span>
      <span className="block text-xs text-muted-foreground">
       {row.client.onboardingBypassed ? 'Onboarding skipped' : row.client.onboardingStep ? `Onboarding: ${humanize(row.client.onboardingStep)}` : 'Onboarding not started'}
      </span>
     </>
    ) : (
     <span className="text-muted-foreground">Not signed up</span>
    )}
   </td>
   <td className="px-4 py-3 text-sm">
    <div className="flex flex-col items-start gap-1.5">
     <PinBadge pin={row.loginPin} />
     {row.pendingApproval && <WaitingBadge approval={row.pendingApproval} />}
     {row.blockedReason && <p className="text-xs text-rose-700 dark:text-rose-400 max-w-[260px]">{row.blockedReason}</p>}
    </div>
   </td>
   <td className="px-4 py-3 text-right whitespace-nowrap">
    {canSetUp && (
     <button type="button" onClick={onSetUp} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold text-white bg-[#018752] hover:bg-[#017044]">
      <KeyRound className="w-3.5 h-3.5" aria-hidden /> Set up PIN
     </button>
    )}
   </td>
  </tr>
 );
}

function PinRow({ row, canManage, onChange, onDisable, onReEnable }: {
 row: ClientPinRow; canManage: boolean; onChange: () => void; onDisable: () => void; onReEnable: () => void;
}) {
 const pin = row.loginPin;
 const waiting = !!row.pendingApproval;
 return (
  <tr className="hover:bg-muted/30 transition-colors align-top">
   <td className="px-4 py-3 text-sm">
    <span className="block font-medium text-foreground">{row.employeeName || '—'}</span>
    <span className="block text-xs text-muted-foreground">{[row.staffId && `IPPIS ${row.staffId}`, row.phone].filter(Boolean).join(' · ')}</span>
    {row.onboardingBypassed && <span className="block text-xs text-muted-foreground">Onboarding skipped</span>}
   </td>
   <td className="px-4 py-3 text-sm text-muted-foreground">{row.agency || '—'}</td>
   <td className="px-4 py-3 text-sm">
    <div className="flex flex-col items-start gap-1.5">
     <PinBadge pin={pin} />
     {row.pendingApproval && <WaitingBadge approval={row.pendingApproval} />}
     {!pin.enabled && pin.disabledAt && (
      <p className="text-xs text-muted-foreground max-w-[260px]">
       Disabled {formatDate(pin.disabledAt)}{pin.disabledBy ? ` by ${pin.disabledBy.fullName}` : ''}
       {pin.disabledReason && <span className="block text-foreground/80">&ldquo;{pin.disabledReason}&rdquo;</span>}
      </p>
     )}
    </div>
   </td>
   <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
    <span className="block text-sm text-foreground">{formatDate(pin.pinSetAt)}</span>
    {pin.requestedBy && <span className="block">Requested by {pin.requestedBy.fullName}</span>}
    {pin.approvedBy && <span className="block">Approved by {pin.approvedBy.fullName}</span>}
   </td>
   <td className="px-4 py-3 whitespace-nowrap text-sm text-muted-foreground">{pin.lastUsedAt ? formatDate(pin.lastUsedAt) : 'Never'}</td>
   <td className="px-4 py-3 text-right whitespace-nowrap">
    {canManage && (
     <div className="inline-flex gap-2">
      <button type="button" onClick={onChange} disabled={waiting} title={waiting ? 'A request for this client is waiting for approval' : undefined} className={`${ROW_BUTTON} text-foreground`}>
       Change PIN
      </button>
      {pin.enabled ? (
       <button type="button" onClick={onDisable} className={`${ROW_BUTTON} text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/20`}>
        Disable
       </button>
      ) : (
       <button type="button" onClick={onReEnable} disabled={waiting} title={waiting ? 'A request for this client is waiting for approval' : undefined} className={`${ROW_BUTTON} text-emerald-800 dark:text-emerald-300`}>
        Re-enable
       </button>
      )}
     </div>
    )}
   </td>
  </tr>
 );
}

/** Shared frame for the two dialogs, matching the other configuration dialogs. */
function DialogFrame({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
 useEffect(() => {
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
 }, [onClose]);

 return createPortal(
  <div className="fixed inset-0 z-modal flex items-center justify-center">
   <div className="fixed inset-0 bg-white/30 dark:bg-white/10 backdrop-blur-md" onClick={onClose}></div>
   <div role="dialog" aria-modal="true" aria-label={label} className="relative bg-card rounded-2xl p-6 w-full max-w-md mx-4 max-h-[90vh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl shadow-black/10">
    {children}
   </div>
  </div>,
  document.body,
 );
}

/**
 * Set up or change a PIN. The PIN lives only in this component's state: it's never logged,
 * stored or put in a URL, and it's gone when the dialog closes (the component unmounts).
 */
function PinDialog({ target, onClose }: { target: PinTarget; onClose: () => void }) {
 const { addToast } = useToast();
 const { saving, setUpPin, changePin } = useClientPinActions();
 const [pin, setPin] = useState('');
 const [confirmPin, setConfirmPin] = useState('');
 const [visible, setVisible] = useState(false);
 const [attempted, setAttempted] = useState(false);
 const [serverError, setServerError] = useState<string | null>(null);

 const close = () => {
  setPin('');
  setConfirmPin('');
  onClose();
 };

 const problem = pinProblem(pin, confirmPin);
 // Speak up early for a guessable PIN; wait for the confirmation (or a submit) for the rest.
 const shownProblem = attempted || (pin.length === LOGIN_PIN_LENGTH && confirmPin.length === LOGIN_PIN_LENGTH) || (pin.length === LOGIN_PIN_LENGTH && isGuessablePin(pin)) ? problem : null;
 const title = target.mode === 'setup' ? 'Set up login PIN' : 'Change login PIN';

 const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  setAttempted(true);
  setServerError(null);
  if (problem) return;
  const result = target.mode === 'setup' ? await setUpPin(target.ippisRecordId, pin) : await changePin(target.clientId, pin);
  if (!result.ok) {
   setServerError(result.message);
   return;
  }
  addToast('Sent for approval', 'success');
  close();
 };

 const pinInput = (id: string, value: string, onChange: (v: string) => void, label: string) => (
  <div>
   <label htmlFor={id} className={LABEL}>{label}</label>
   <input
    id={id}
    type={visible ? 'text' : 'password'}
    inputMode="numeric"
    pattern="[0-9]*"
    autoComplete="off"
    data-1p-ignore
    data-lpignore="true"
    maxLength={LOGIN_PIN_LENGTH}
    value={value}
    onChange={(e) => { onChange(cleanPinInput(e.target.value)); setServerError(null); }}
    aria-invalid={!!shownProblem || !!serverError}
    aria-describedby="pin-problem"
    className={`${INPUT} tracking-[0.4em] font-mono`}
   />
  </div>
 );

 return (
  <DialogFrame label={title} onClose={close}>
   <h3 className="text-lg font-semibold text-foreground">{title}</h3>
   <p className="text-sm text-muted-foreground mt-1">
    {target.name}{target.phone ? ` · ${target.phone}` : ''}
   </p>

   <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
    <p>Give this PIN to the client privately, in person or by phone. Never send it by email, chat or SMS, and don&apos;t write it down.</p>
    <p>
     {target.mode === 'setup'
      ? 'It goes to a second admin for approval. Once approved, onboarding is skipped (no BVN, NIN or face match) and the client can sign in and request loans.'
      : 'It goes to a second admin for approval. Once approved, the old PIN stops working and the client is signed out everywhere.'}
    </p>
   </div>

   <form onSubmit={handleSubmit} className="space-y-4 mt-4" noValidate>
    {pinInput('client-pin', pin, setPin, `New PIN (${LOGIN_PIN_LENGTH} digits)`)}
    {pinInput('client-pin-confirm', confirmPin, setConfirmPin, 'Confirm PIN')}

    <button type="button" onClick={() => setVisible((v) => !v)} aria-pressed={visible} className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:underline">
     {visible ? <EyeOff className="w-4 h-4" aria-hidden /> : <Eye className="w-4 h-4" aria-hidden />}
     {visible ? 'Hide PIN' : 'Show PIN'}
    </button>

    <p id="pin-problem" role="alert" className="text-xs text-rose-700 dark:text-rose-400 min-h-[1rem]">
     {serverError || shownProblem || ''}
    </p>

    <div className="flex gap-3 pt-1">
     <button type="button" onClick={close} className="flex-1 h-11 rounded-lg text-sm text-foreground/90 bg-muted/50 hover:bg-slate-200 dark:hover:bg-slate-800">Cancel</button>
     <button type="submit" disabled={saving} className="flex-1 h-11 rounded-lg text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50">
      <ButtonLoader loading={saving} loadingText="Sending...">Send for approval</ButtonLoader>
     </button>
    </div>
   </form>
  </DialogFrame>
 );
}

function DisableDialog({ target, onClose }: { target: DisableTarget; onClose: () => void }) {
 const { addToast } = useToast();
 const { saving, disablePin } = useClientPinActions();
 const [reason, setReason] = useState('');
 const [attempted, setAttempted] = useState(false);
 const [serverError, setServerError] = useState<string | null>(null);

 const trimmed = reason.trim();
 const problem = trimmed.length < REASON_MIN ? `Give a reason of at least ${REASON_MIN} characters.` : trimmed.length > REASON_MAX ? `Keep the reason under ${REASON_MAX} characters.` : null;

 const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  setAttempted(true);
  setServerError(null);
  if (problem) return;
  const result = await disablePin(target.clientId, trimmed);
  if (!result.ok) {
   setServerError(result.message);
   return;
  }
  addToast('PIN disabled', 'success');
  onClose();
 };

 return (
  <DialogFrame label="Disable login PIN" onClose={onClose}>
   <h3 className="text-lg font-semibold text-foreground">Disable login PIN?</h3>
   <p className="text-sm text-muted-foreground mt-2">
    This takes effect immediately for <span className="font-medium text-foreground">{target.name}</span>: they&apos;re signed out and go back to signing in with an SMS code. Turning the PIN back on needs a second admin&apos;s approval.
   </p>
   <form onSubmit={handleSubmit} className="space-y-3 mt-4" noValidate>
    <div>
     <label htmlFor="pin-disable-reason" className={LABEL}>Reason</label>
     <textarea
      id="pin-disable-reason"
      value={reason}
      maxLength={REASON_MAX}
      onChange={(e) => { setReason(e.target.value); setServerError(null); }}
      placeholder="e.g. Client reported their phone stolen"
      aria-invalid={attempted && !!problem}
      aria-describedby="pin-disable-problem"
      className={`${INPUT} min-h-[100px]`}
     />
     <span className="text-[11px] text-muted-foreground mt-1 block text-right">{trimmed.length}/{REASON_MAX}</span>
    </div>
    <p id="pin-disable-problem" role="alert" className="text-xs text-rose-700 dark:text-rose-400 min-h-[1rem]">
     {serverError || (attempted ? problem : '') || ''}
    </p>
    <div className="flex gap-3">
     <button type="button" onClick={onClose} className="flex-1 h-11 rounded-lg text-sm text-foreground/90 bg-muted/50 hover:bg-slate-200 dark:hover:bg-slate-800">Cancel</button>
     <button type="submit" disabled={saving} className="flex-1 h-11 rounded-lg text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50">
      <ButtonLoader loading={saving} loadingText="Disabling...">Disable PIN</ButtonLoader>
     </button>
    </div>
   </form>
  </DialogFrame>
 );
}
