import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import type { SalesDocumentJsonld } from '@/lib/sales';

/**
 * Payments and open items (module `payments`, ERP E4). Typed by hand until
 * the kubb client is regenerated; mirrors App\Entity\Payment,
 * PaymentAllocation and PaymentsController.
 */
export const PAYMENT_METHODS = ['bank_transfer', 'direct_debit', 'cash', 'card', 'paypal', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number] | 'offset';

/** What the user records: money in, money back to the customer, or an offset without money. */
export type PaymentKind = 'incoming' | 'refund' | 'offset';

export type PaymentAllocationRow = {
  id: string;
  document: string;
  documentNumber: string | null;
  documentType: string;
  amountMinor: number;
};

export type Payment = {
  '@id': string;
  id: string;
  customer: string | null;
  customerName: string | null;
  amountMinor: number;
  allocatedMinor: number;
  unallocatedMinor: number;
  currency: string;
  receivedOn: string;
  method: PaymentMethod;
  reference: string | null;
  payerName: string | null;
  note: string | null;
  createdByName: string | null;
  allocationList: PaymentAllocationRow[];
};

export type PaymentAllocation = {
  '@id': string;
  id: string;
  payment: string;
  document: string;
  amountMinor: number;
  receivedOn: string;
  method: PaymentMethod;
  documentNumber: string | null;
};

export type AgeingBuckets = { notDue: number; days1to30: number; days31to60: number; days61to90: number; over90: number };
export const BUCKETS: (keyof AgeingBuckets)[] = ['notDue', 'days1to30', 'days31to60', 'days61to90', 'over90'];

export type OpenItemsSummary = {
  asOf: string;
  currencies: { currency: string; openMinor: number; overdueMinor: number; count: number; buckets: AgeingBuckets }[];
  customers: {
    customer: { id: string; name: string } | null;
    currency: string;
    openMinor: number;
    overdueMinor: number;
    count: number;
    oldestDueDate: string | null;
  }[];
  unallocated: { currency: string; amountMinor: number; count: number }[];
};

export type PaymentInput = {
  customer: string | null;
  amountMinor: number;
  currency: string;
  receivedOn: string;
  method: PaymentMethod;
  reference?: string | null;
  payerName?: string | null;
  note?: string | null;
  allocations: { document: string; amountMinor: number }[];
};

const workspace = () => `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}`;

export async function recordPayment(input: PaymentInput): Promise<void> {
  await api.post('/payments', { workspace: workspace(), ...input });
}

export async function allocatePayment(paymentId: string, allocations: PaymentInput['allocations']): Promise<void> {
  await api.post(`/payments/${paymentId}/allocations`, { allocations });
}

export async function deletePayment(paymentId: string): Promise<void> {
  await api.delete(`/payments/${paymentId}`);
}

export async function deleteAllocation(allocationId: string): Promise<void> {
  await api.delete(`/payment_allocations/${allocationId}`);
}

export async function fetchOpenItemsSummary(): Promise<OpenItemsSummary> {
  const r = await api.get<OpenItemsSummary>('/open_items/summary', { params: { workspace: readAuth(WORKSPACE_STORAGE_KEY) } });
  return r.data;
}

/** Open invoices and credit notes, oldest due first; optionally of one customer. */
export async function fetchOpenDocuments(customerIri?: string | null): Promise<SalesDocumentJsonld[]> {
  const params: Record<string, string> = {
    workspace: workspace(),
    status: 'posted',
    'exists[openMinor]': 'true',
    'exists[settledOn]': 'false',
    'order[dueDate]': 'asc',
    itemsPerPage: '200', // the API's maximum; the summary carries the full totals
  };
  if (customerIri) params.customer = customerIri;
  const r = await api.get<{ member: SalesDocumentJsonld[] }>('/business_documents', { params });
  return r.data.member.filter((d) => (d.openMinor ?? 0) !== 0);
}

export type PaymentState = 'open' | 'partial' | 'paid' | 'overdue' | 'credit';

/** How a posted document stands; null for documents that are no receivable. */
export function paymentState(d: Pick<SalesDocumentJsonld, 'openMinor' | 'grossMinor' | 'dueDate' | 'type'>, today = isoToday()): PaymentState | null {
  if (d.openMinor == null) return null;
  if (d.openMinor === 0) return 'paid';
  if (d.openMinor < 0) return 'credit';
  if (d.dueDate && d.dueDate.slice(0, 10) < today) return 'overdue';
  return d.openMinor < d.grossMinor ? 'partial' : 'open';
}

export const PAYMENT_STATE_BADGE: Record<PaymentState, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  open: 'outline',
  partial: 'secondary',
  paid: 'default',
  overdue: 'destructive',
  credit: 'secondary',
};

export function isoToday(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whole days a due date lies in the past (0 when not overdue). */
export function daysOverdue(dueDate: string | null | undefined, today = isoToday()): number {
  const due = dueDate?.slice(0, 10);
  if (!due || due >= today) return 0;
  return Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000);
}

/** "95,50" / "-12" → minor units; null when not an amount. Sign allowed. */
export function parseSignedMinor(raw: string): number | null {
  // "1.234,56" (German) or "1234.56": with a comma, dots are thousands separators.
  const compact = raw.trim().replace(/\s/g, '');
  const s = compact.includes(',') ? compact.replace(/\./g, '').replace(',', '.') : compact;
  if (!/^-?\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

/** Minor units as the amount inputs show them ("95,50"). */
export function minorToInput(minor: number, locale: string): string {
  return (minor / 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
}

// ---------------------------------------------------------------- bank statements (E4b)

export type BankTransaction = {
  '@id': string;
  id: string;
  statement: string;
  bookingDate: string;
  valueDate: string | null;
  amountMinor: number;
  currency: string;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  remittance: string | null;
  reference: string | null;
  endToEndId: string | null;
  state: 'open' | 'booked' | 'ignored';
  paymentDocuments?: { number: string | null; document: string }[];
  payment?: string | null;
};

export type BankSuggestion = {
  confidence: 'high' | 'medium' | 'low';
  reason: 'reference' | 'customer_amount' | 'customer' | 'amount';
  customer: { id: string; name: string } | null;
  allocations: { document: string; number: string | null; type: string; openMinor: number; amountMinor: number }[];
};

export type BankStatement = {
  '@id': string;
  id: string;
  format: string;
  accountIban: string | null;
  fromDate: string | null;
  toDate: string | null;
  fileName: string;
  transactionCount: number;
  duplicateCount: number;
  createdAt: string;
  createdByName: string | null;
};

export type ImportResult = { created: boolean; imported: number; duplicates: number; statements: Pick<BankStatement, 'id' | 'accountIban' | 'transactionCount'>[] };

export async function importBankStatement(file: File): Promise<ImportResult> {
  const form = new FormData();
  form.append('workspace', workspace());
  form.append('file', file);
  const r = await api.post<ImportResult>('/bank_statements/import', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  return r.data;
}

export async function fetchBankSuggestions(): Promise<{ transaction: BankTransaction; suggestion: BankSuggestion | null }[]> {
  const r = await api.get<{ items: { transaction: BankTransaction; suggestion: BankSuggestion | null }[] }>('/bank_transaction_suggestions', {
    params: { workspace: readAuth(WORKSPACE_STORAGE_KEY) },
  });
  return r.data.items;
}

export async function bookBankTransaction(
  id: string,
  input: { customer: string | null; allocations: { document: string; amountMinor: number }[]; note?: string | null },
): Promise<void> {
  await api.post(`/bank_transactions/${id}/book`, input);
}

export async function ignoreBankTransaction(id: string, ignored: boolean): Promise<void> {
  await api.post(`/bank_transactions/${id}/ignore`, { ignored });
}

export async function deleteBankStatement(id: string): Promise<void> {
  await api.delete(`/bank_statements/${id}`);
}
