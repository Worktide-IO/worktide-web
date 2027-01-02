import { useEffect, useState } from 'react';

import type { HydraItemBaseSchema } from '@/api/types/HydraItemBaseSchema.ts';
import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import type { TaxCategory } from '@/lib/erpSettings';
import { useWorkspaceRole, type WorkspaceRole } from '@/hooks/useWorkspaceRole';

/** Sales document types in chain order (mirrors BusinessDocument::SALES_TYPES). */
export const SALES_TYPES = ['quote', 'order', 'delivery_note', 'invoice', 'credit_note', 'cancellation', 'dunning_notice'] as const;
/** Purchasing (E6b, module purchasing): same model, bought in instead of sold. */
export const PURCHASE_TYPES = ['purchase_order', 'goods_receipt'] as const;
/** Every business document type; the name stays from the time there were only sales. */
export type SalesDocumentType = (typeof SALES_TYPES)[number] | (typeof PURCHASE_TYPES)[number];

export function isPurchaseType(type: SalesDocumentType): boolean {
  return (PURCHASE_TYPES as readonly string[]).includes(type);
}

/** Where a document opens: purchasing documents under /purchase-orders. */
export function documentPath(type: SalesDocumentType | undefined, id: string | undefined): string {
  return `${type && isPurchaseType(type) ? '/purchase-orders' : '/sales-documents'}/${id ?? ''}`;
}

/** Types a person creates directly; credit notes and cancellations come from an invoice. */
export const CREATABLE_TYPES: SalesDocumentType[] = ['quote', 'order', 'delivery_note', 'invoice'];

export type SalesDocumentStatus = 'draft' | 'posted' | 'cancelled';

export const STATUS_BADGE: Record<SalesDocumentStatus, 'secondary' | 'default' | 'outline'> = {
  draft: 'secondary',
  posted: 'default',
  cancelled: 'outline',
};

export type Address = {
  recipient?: string | null;
  attention?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  zip?: string | null;
  city?: string | null;
  country?: string | null;
};

export type TaxBreakdownRow = { category: TaxCategory; ratePercent: string; netMinor: number; taxMinor: number };

export type SalesDocumentJsonld = HydraItemBaseSchema & {
  id?: string;
  type: SalesDocumentType;
  status: SalesDocumentStatus;
  number: string | null;
  customer: string;
  customerName: string | null;
  project?: string | null;
  documentDate: string;
  serviceDate?: string | null;
  /** Start of the Leistungszeitraum; serviceDate is then its end. */
  servicePeriodStart?: string | null;
  /** Billing run that drafted the invoice (E3). */
  billingRun?: string | null;
  dueDate?: string | null;
  prepaidAt?: string | null;
  prepaidVia?: string | null;
  currency: string;
  paymentTerm?: string | null;
  /** Where delivery notes and invoices book tracked goods out from (E5c); empty = default warehouse. */
  warehouse?: string | null;
  billingAddress?: Address | null;
  shippingAddress?: Address | null;
  subject?: string | null;
  customerReference?: string | null;
  introText?: string | null;
  closingText?: string | null;
  source?: string | null;
  corrects?: string | null;
  netMinor: number;
  taxMinor: number;
  grossMinor: number;
  taxBreakdown: TaxBreakdownRow[];
  paymentTermText?: string | null;
  postedAt?: string | null;
  contentHash?: string | null;
  cancelledAt?: string | null;
  /** Purchase orders (E6c): closed with a rest that will not come. */
  closedAt?: string | null;
  sentAt?: string | null;
  /** Set once the XRechnung is archived (e-invoice module). */
  einvoiceChecksum?: string | null;
  /** Receivables (E4): still owed (+) or owed back (−); null when not a receivable. */
  openMinor?: number | null;
  /** Day the receivable was settled; null while open. */
  settledOn?: string | null;
  /** Invoices (E4c): highest level of a posted dunning notice, 0 when never dunned. */
  dunnedLevel?: number;
  /** Invoices: date of the latest posted dunning notice. */
  dunnedOn?: string | null;
};

export type SalesLineJsonld = HydraItemBaseSchema & {
  id?: string;
  document: string;
  lineType: 'item' | 'text';
  position: number;
  product?: string | null;
  sku?: string | null;
  name: string;
  description?: string | null;
  quantity: string;
  unit: string;
  unitPriceNet: string;
  discountPercent?: string | null;
  taxCode?: string | null;
  taxCategory?: TaxCategory | null;
  taxRatePercent?: string | null;
  netMinor: number;
  sourceLine?: string | null;
};

export type CompanyProfileJsonld = HydraItemBaseSchema & {
  id?: string;
  legalName: string;
  addressLine1: string;
  addressLine2?: string | null;
  zip: string;
  city: string;
  country: string;
  vatId?: string | null;
  taxNumber?: string | null;
  baseCurrency: string;
  iban?: string | null;
  bic?: string | null;
  bankName?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  registerEntry?: string | null;
  managingDirectors?: string | null;
  isSmallBusiness: boolean;
};

export type TaxSuggestions = {
  treatment: 'domestic' | 'eu_business' | 'eu_consumer' | 'export' | 'small_business';
  taxCodes: string[];
  convertInto: SalesDocumentType[];
};

/** Common UN/ECE Rec 20 units; the API accepts any code, these are offered. */
export const UNITS = ['C62', 'HUR', 'DAY', 'KGM', 'MTR', 'LTR', 'MTK', 'SET', 'PA'] as const;

export const idOf = (iri: string | null | undefined): string | undefined => (iri ? iri.split('/').pop() : undefined);

/** "12,5" / "12.5" → "12.5"; empty stays empty so the API default applies. */
export const decimalInput = (v: string): string => v.trim().replace(/\s/g, '').replace(',', '.');

type Matrix = Record<WorkspaceRole, Record<string, boolean>>;
const matrixCache = new Map<string, Promise<Matrix>>();

/**
 * Whether the current user holds a capability in the active workspace:
 * the role's default plus the workspace's overrides, as the permission
 * matrix reports them. Gates UI only — the API decides.
 */
export function useCapability(capability: string): { allowed: boolean; isLoading: boolean } {
  const { role, isLoading: roleLoading } = useWorkspaceRole();
  const [matrix, setMatrix] = useState<Matrix | null>(null);

  useEffect(() => {
    const wsId = readAuth(WORKSPACE_STORAGE_KEY) ?? '';
    let p = matrixCache.get(wsId);
    if (!p) {
      p = api.get<{ matrix: Matrix }>('/permissions/matrix').then((r) => r.data.matrix);
      p.catch(() => matrixCache.delete(wsId));
      matrixCache.set(wsId, p);
    }
    let cancelled = false;
    p.then((m) => {
      if (!cancelled) setMatrix(m);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return {
    allowed: role !== null && matrix !== null && Boolean(matrix[role]?.[capability]),
    isLoading: roleLoading || matrix === null,
  };
}

export const postDocument = (id: string) => api.post<SalesDocumentJsonld>(`/business_documents/${id}/post`, {});
export const convertDocument = (id: string, type: SalesDocumentType) =>
  api.post<SalesDocumentJsonld>(`/business_documents/${id}/convert`, { type });
export const cancelDocument = (id: string) =>
  api.post<{ document: SalesDocumentJsonld; cancellation: SalesDocumentJsonld | null }>(`/business_documents/${id}/cancel`, {});
export const fetchTaxSuggestions = (id: string) =>
  api.get<TaxSuggestions>(`/business_documents/${id}/tax_suggestions`).then((r) => r.data);
