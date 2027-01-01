import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';

/**
 * Accounting export (module `accounting_export`, ERP E4d): DATEV booking
 * batch plus document images. Typed by hand; mirrors
 * App\Entity\AccountingExportSettings, AccountingExport and
 * AccountingExportsController.
 */
export type AccountingExportSettings = {
  '@id'?: string;
  id?: string;
  consultantNumber: number | null;
  clientNumber: number | null;
  chart: 'skr03' | 'skr04';
  accountLength: number;
  fiscalYearStartMonth: number;
  bankAccount: string;
  cashAccount: string;
  collectiveDebtor: string;
  debtorFromCustomerNumber: boolean;
  lockBookings: boolean;
  revenueAccounts: Record<string, string>;
};

export type AccountingExportRow = {
  '@id': string;
  id: string;
  format: string;
  periodFrom: string;
  periodTo: string;
  documentCount: number;
  paymentCount: number;
  rowCount: number;
  fileName: string;
  createdAt: string;
  createdByName: string | null;
};

export type ExportPreview = {
  from: string;
  to: string;
  documents: number;
  payments: number;
  rows: number;
  problems: string[];
  notes: string[];
  ready: boolean;
};

/** Mirrors App\Erp\Accounting\Datev\DatevChart: what "use the standard accounts" fills in. */
export const CHART_DEFAULTS: Record<AccountingExportSettings['chart'], { bank: string; cash: string; revenue: Record<string, string> }> = {
  skr03: { bank: '1200', cash: '1000', revenue: { 'DE-19': '8400', 'DE-7': '8300', 'DE-EXEMPT': '8100', 'DE-RC': '8337', 'DE-IGL': '8125', 'DE-EXPORT': '8120' } },
  skr04: { bank: '1800', cash: '1600', revenue: { 'DE-19': '4400', 'DE-7': '4300', 'DE-EXEMPT': '4100', 'DE-RC': '4337', 'DE-IGL': '4125', 'DE-EXPORT': '4120' } },
};

export const DEFAULT_SETTINGS: AccountingExportSettings = {
  consultantNumber: null,
  clientNumber: null,
  chart: 'skr03',
  accountLength: 4,
  fiscalYearStartMonth: 1,
  bankAccount: '1200',
  cashAccount: '1000',
  collectiveDebtor: '10000',
  debtorFromCustomerNumber: true,
  lockBookings: true,
  revenueAccounts: CHART_DEFAULTS.skr03.revenue,
};

const wsId = () => readAuth(WORKSPACE_STORAGE_KEY);

export async function fetchExportSettings(): Promise<AccountingExportSettings | null> {
  const r = await api.get<{ member: AccountingExportSettings[] }>('/accounting_export_settings', { params: { workspace: wsId() } });
  return r.data.member[0] ?? null;
}

export async function saveExportSettings(settings: AccountingExportSettings): Promise<AccountingExportSettings> {
  const { '@id': iri, id, ...body } = settings;
  void id;
  if (iri) {
    const r = await api.patch<AccountingExportSettings>(iri.replace(/^\/v1/, ''), body, { headers: { 'Content-Type': 'application/merge-patch+json' } });
    return r.data;
  }
  const r = await api.post<AccountingExportSettings>('/accounting_export_settings', { ...body, workspace: `/v1/workspaces/${wsId()}` });
  return r.data;
}

export async function fetchExportPreview(from: string, to: string): Promise<ExportPreview> {
  const r = await api.get<ExportPreview>('/accounting_export_preview', { params: { workspace: wsId(), from, to } });
  return r.data;
}

export async function fetchExports(): Promise<AccountingExportRow[]> {
  const r = await api.get<{ member: AccountingExportRow[] }>('/accounting_exports', { params: { workspace: wsId() } });
  return r.data.member;
}

export async function createExport(from: string, to: string): Promise<AccountingExportRow> {
  const r = await api.post<AccountingExportRow>('/accounting_exports', { workspace: `/v1/workspaces/${wsId()}`, from, to });
  return r.data;
}

export async function deleteExport(id: string): Promise<void> {
  await api.delete(`/accounting_exports/${id}`);
}

export async function downloadExport(row: Pick<AccountingExportRow, 'id' | 'fileName'>): Promise<void> {
  const r = await api.get<Blob>(`/accounting_exports/${row.id}/download`, { responseType: 'blob' });
  const url = URL.createObjectURL(r.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = row.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** First and last day of the month before `today`, as the usual monthly hand-over. */
export function lastMonth(today = new Date()): { from: string; to: string } {
  const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const last = new Date(today.getFullYear(), today.getMonth(), 0);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from: iso(first), to: iso(last) };
}
