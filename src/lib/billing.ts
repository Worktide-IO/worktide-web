import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';

/**
 * Service billing (module `billing_services`, ERP E3): hourly rates and
 * billing runs. Typed by hand until the kubb client is regenerated; mirrors
 * App\Entity\HourlyRate, App\Entity\BillingRun and BillingRunsController.
 */
export type HourlyRate = {
  '@id': string;
  id: string;
  customer: string | null;
  project: string | null;
  user: string | null;
  typeOfWork: string | null;
  rateMinor: number;
  currency: string;
  validFrom: string | null;
  note: string | null;
  customerName: string | null;
  projectName: string | null;
  userName: string | null;
  typeOfWorkName: string | null;
};

export type BillingDetail = 'grouped' | 'entries';
export const ROUNDING_OPTIONS = [0, 5, 6, 10, 15, 30] as const;

export type BillingWarningCode = 'no_rate' | 'currency_mismatch' | 'no_tax_code' | 'incomplete_address';

export type BillingPreviewLine = {
  kind: 'time' | 'subscription';
  name: string;
  description: string | null;
  quantity: string;
  unit: string;
  unitPriceMinor: number;
  netMinor: number;
  minutes: number;
  timeEntryCount: number;
  periodStart: string | null;
  periodEnd: string | null;
};

export type BillingPreviewCustomer = {
  customer: { '@id': string; id: string; name: string };
  currency: string;
  billable: boolean;
  taxCode: { id: string; code: string; name: string } | null;
  netMinor: number;
  minutes: number;
  timeEntryCount: number;
  warnings: { code: BillingWarningCode; count: number; minutes: number }[];
  lines: BillingPreviewLine[];
};

export type BillingPreview = {
  customers: BillingPreviewCustomer[];
  unassigned: { count: number; minutes: number };
};

export type BillingRunInput = {
  from: string;
  to: string;
  roundingMinutes: number;
  detail: BillingDetail;
  customers?: string[];
};

export type BillingRunResult = {
  '@id': string;
  id: string;
  documents: { '@id': string; id: string; customerName: string | null; netMinor: number; currency: string }[];
};

export type BillingRun = {
  '@id': string;
  id: string;
  periodFrom: string;
  periodTo: string;
  options: { roundingMinutes: number; detail: BillingDetail };
  documentCount: number;
  timeEntryCount: number;
  subscriptionLineCount: number;
  rolledBackAt: string | null;
  rolledBackByName: string | null;
  createdByName: string | null;
  createdAt: string;
};

const workspace = () => `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}`;

export async function previewBillingRun(input: BillingRunInput): Promise<BillingPreview> {
  const r = await api.post<BillingPreview>('/billing_runs/preview', { workspace: workspace(), ...input });
  return r.data;
}

export async function executeBillingRun(input: BillingRunInput & { customers: string[] }): Promise<BillingRunResult> {
  const r = await api.post<BillingRunResult>('/billing_runs', { workspace: workspace(), ...input });
  return r.data;
}

export async function rollbackBillingRun(id: string): Promise<{ deleted: number; kept: number }> {
  const r = await api.post<{ deleted: number; kept: number }>(`/billing_runs/${id}/rollback`, {});
  return r.data;
}

/** Hours with up to two decimals from minutes, for display. */
export function hoursLabel(minutes: number, locale: string): string {
  return (minutes / 60).toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/** First and last day of the previous month, as Y-m-d — the usual billing period. */
export function previousMonth(today = new Date()): { from: string; to: string } {
  const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const last = new Date(today.getFullYear(), today.getMonth(), 0);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from: iso(first), to: iso(last) };
}

/** Major units as the API expects them in the rate form ("95,50" → 9550). Null when not a valid amount. */
export function parseMinor(raw: string): number | null {
  const s = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
