import { useInvalidate, useList } from '@refinedev/core';

import type { HydraItemBaseSchema } from '@/api/types/HydraItemBaseSchema.ts';
import { readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import type { Row } from '@/lib/refine';

export type BusinessDocumentType =
  | 'quote'
  | 'order'
  | 'delivery_note'
  | 'invoice'
  | 'credit_note'
  | 'cancellation'
  | 'dunning_notice'
  | 'purchase_order'
  | 'goods_receipt';

/** Display order of the document types (the API returns them unordered). */
export const DOCUMENT_TYPE_ORDER: BusinessDocumentType[] = [
  'quote',
  'order',
  'delivery_note',
  'invoice',
  'credit_note',
  'cancellation',
  'dunning_notice',
  'purchase_order',
  'goods_receipt',
];

export type NumberRangeResetPolicy = 'never' | 'yearly' | 'monthly';

export type NumberRangeJsonld = HydraItemBaseSchema & {
  id?: string;
  documentType: BusinessDocumentType;
  pattern: string;
  resetPolicy: NumberRangeResetPolicy;
  startNumber: number;
  nextNumber: number;
  currentPeriod: string;
  preview?: string | null;
};

export type TaxCategory =
  | 'standard'
  | 'reduced'
  | 'special'
  | 'zero'
  | 'exempt'
  | 'reverse_charge'
  | 'intra_community'
  | 'export';

export const TAX_CATEGORIES: TaxCategory[] = [
  'standard',
  'reduced',
  'special',
  'zero',
  'exempt',
  'reverse_charge',
  'intra_community',
  'export',
];

/** Categories that always carry 0 % (mirrors TaxCategory::isZeroRated() in the API). */
export const isZeroRated = (c: TaxCategory) => !['standard', 'reduced', 'special'].includes(c);

export type TaxCodeJsonld = HydraItemBaseSchema & {
  id?: string;
  code: string;
  name: string;
  country: string;
  category: TaxCategory;
  ratePercent: string;
  validFrom?: string | null;
  validTo?: string | null;
  active: boolean;
  accountingKey?: string | null;
  position: number;
};

export type PaymentTermJsonld = HydraItemBaseSchema & {
  id?: string;
  code: string;
  name: string;
  netDays: number;
  discountPercent?: string | null;
  discountDays?: number | null;
  printText?: string | null;
  active: boolean;
  position: number;
};

export function useWorkspaceList<T extends HydraItemBaseSchema>(resource: string, enabled: boolean) {
  const invalidate = useInvalidate();
  const wsId = readAuth(WORKSPACE_STORAGE_KEY);
  const { result, query } = useList<Row<T>>({
    resource,
    pagination: { mode: 'off' },
    filters: wsId ? [{ field: 'workspace', operator: 'eq', value: `/v1/workspaces/${wsId}` }] : [],
    queryOptions: { enabled: Boolean(wsId) && enabled },
  });

  return {
    rows: result?.data ?? [],
    isLoading: query.isLoading && enabled,
    refresh: () => void invalidate({ resource, invalidates: ['list'] }),
  };
}

export const useNumberRanges = (enabled: boolean) => useWorkspaceList<NumberRangeJsonld>('number_ranges', enabled);
export const useTaxCodes = (enabled: boolean) => useWorkspaceList<TaxCodeJsonld>('tax_codes', enabled);
export const usePaymentTerms = (enabled: boolean) => useWorkspaceList<PaymentTermJsonld>('payment_terms', enabled);

/** "30 Tage netto" / "14 Tage 2 % Skonto, 30 Tage netto" — the generated text documents print. */
export function paymentTermSummary(
  term: Pick<PaymentTermJsonld, 'netDays' | 'discountPercent' | 'discountDays'>,
  t: (key: string, opts?: Record<string, unknown>) => string,
  locale: string,
): string {
  const net = term.netDays === 0 ? t('payment_terms.summary_immediate') : t('payment_terms.summary_net', { days: term.netDays });
  if (term.discountPercent == null || term.discountDays == null) {
    return net;
  }
  const percent = Number(term.discountPercent).toLocaleString(locale, { maximumFractionDigits: 2 });
  return `${t('payment_terms.summary_discount', { days: term.discountDays, percent })}, ${net}`;
}

/** The API's 422 body as one readable line ("pattern: …; nextNumber: …"). */
export function apiErrorText(err: unknown): string | null {
  const data = (err as { response?: { data?: { detail?: string; violations?: { propertyPath: string; message: string }[] } } })
    ?.response?.data;
  if (data?.violations?.length) {
    return data.violations.map((v) => (v.propertyPath ? `${v.propertyPath}: ${v.message}` : v.message)).join('; ');
  }
  return data?.detail ?? null;
}
