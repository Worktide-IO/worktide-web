import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';

/**
 * Incoming e-invoices (module `einvoice`). Typed by hand until the kubb
 * client is regenerated; mirrors App\Entity\IncomingInvoice.
 */
export type IncomingInvoiceStatus = 'received' | 'approved' | 'rejected';

export type IncomingInvoiceLine = {
  name: string;
  description: string | null;
  sku: string | null;
  quantity: number;
  unit: string | null;
  netPrice: number;
  lineNetMinor: number;
  taxCategory: string | null;
  taxRatePercent: number | null;
};

export type IncomingInvoice = {
  '@id': string;
  id: string;
  status: IncomingInvoiceStatus;
  supplier: string | null;
  supplierName: string;
  sourceEvent: string | null;
  documentNumber: string;
  typeCode: string;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  netMinor: number;
  taxMinor: number;
  grossMinor: number;
  duePayableMinor: number;
  sellerName: string;
  sellerVatId: string | null;
  sellerTaxNumber: string | null;
  payeeIban: string | null;
  paymentReference: string | null;
  buyerReference: string | null;
  paymentTerms: string | null;
  profile: string;
  syntax: 'cii' | 'ubl';
  lines: IncomingInvoiceLine[];
  taxBreakdown: { category: string; ratePercent: number; basisMinor: number; taxMinor: number }[];
  warnings: string[];
  originalFilename: string;
  note: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  rejectionReason: string | null;
  createdAt: string;
};

export type IncomingInvoiceRef = { '@id': string; id: string; status: IncomingInvoiceStatus; documentNumber: string; sellerName: string };

export const INCOMING_STATUS_BADGE: Record<IncomingInvoiceStatus, 'secondary' | 'default' | 'destructive'> = {
  received: 'secondary',
  approved: 'default',
  rejected: 'destructive',
};

/** 380 invoice, 381 credit note, 384 correction; everything else is shown as an invoice. */
export const typeKey = (code: string): 'invoice' | 'credit_note' | 'correction' =>
  code === '381' ? 'credit_note' : code === '384' ? 'correction' : 'invoice';

export async function uploadIncomingInvoice(file: File): Promise<{ invoice: IncomingInvoiceRef; created: boolean }> {
  const form = new FormData();
  form.append('workspace', `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY) ?? ''}`);
  form.append('file', file);
  // Let axios derive the multipart boundary for the FormData body.
  const r = await api.post<IncomingInvoiceRef>('/incoming_invoices/import', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  return { invoice: r.data, created: r.status === 201 };
}

export const importFromInboundEvent = (eventId: string) =>
  api.post<{ invoices: IncomingInvoiceRef[] }>(`/inbound_events/${eventId}/import_einvoices`, {}).then((r) => r.data.invoices);

export const approveIncomingInvoice = (id: string) => api.post(`/incoming_invoices/${id}/approve`, {});
export const rejectIncomingInvoice = (id: string, reason: string) => api.post(`/incoming_invoices/${id}/reject`, { reason });

export async function downloadOriginal(inv: Pick<IncomingInvoice, 'id' | 'originalFilename'>): Promise<void> {
  const r = await api.get<Blob>(`/incoming_invoices/${inv.id}/original`, { responseType: 'blob' });
  const url = URL.createObjectURL(r.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = inv.originalFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Error detail from a blob response (downloads) or a JSON one. */
export async function blobErrorText(err: unknown): Promise<string | null> {
  const data = (err as { response?: { data?: unknown } })?.response?.data;
  if (data instanceof Blob) {
    try {
      return (JSON.parse(await data.text()) as { detail?: string }).detail ?? null;
    } catch {
      return null;
    }
  }
  return (data as { detail?: string } | undefined)?.detail ?? null;
}

/** True for attachments the server would try to read as an e-invoice. */
export const mayBeEInvoice = (a: { filename?: string; mimeType?: string }) =>
  /\.(xml|pdf)$/i.test(a.filename ?? '') || ['application/pdf', 'application/xml', 'text/xml'].includes((a.mimeType ?? '').toLowerCase());

/** Common UN/ECE Rec. 20 unit codes; unknown codes are shown as sent. */
const UNIT_KEYS: Record<string, string> = {
  C62: 'piece', H87: 'piece', XPP: 'piece', EA: 'piece',
  HUR: 'hour', MIN: 'minute', DAY: 'day', WEE: 'week', MON: 'month', ANN: 'year',
  KGM: 'kg', GRM: 'g', TNE: 't', MTR: 'm', MTK: 'm2', MTQ: 'm3', LTR: 'l', KMT: 'km', KWH: 'kwh',
  LS: 'lump_sum', SET: 'set', XPK: 'package', P1: 'percent',
};
export const unitKey = (code: string | null): string | null => (code ? (UNIT_KEYS[code.toUpperCase()] ?? null) : null);
