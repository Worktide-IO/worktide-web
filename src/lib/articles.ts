import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';

/**
 * Article master data (ERP E5a): units, GTIN check, variant matrix, price
 * lists and the price a new document line takes. Typed by hand; mirrors
 * App\Entity\PriceList, PriceListEntry and ProductVariantsController.
 */

/** The UN/ECE Rec. 20 codes offered in the article form; others can be typed. */
export const UNIT_CODES = ['C62', 'H87', 'HUR', 'DAY', 'MON', 'KGM', 'GRM', 'MTR', 'MTK', 'LTR', 'SET', 'PR', 'LS'] as const;

/** GS1 check digit over 8, 12, 13 or 14 digits (mirrors Product::isValidGtin). */
export function isValidGtin(raw: string): boolean {
  const gtin = raw.replace(/[\s-]+/g, '');
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(gtin)) return false;
  const digits = gtin.split('').reverse().map(Number);
  const sum = digits.slice(1).reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[0];
}

export type PriceList = {
  '@id': string;
  id: string;
  name: string;
  currency: string;
  validFrom: string | null;
  validTo: string | null;
  active: boolean;
};

export type PriceListEntry = {
  '@id': string;
  id: string;
  priceList: string;
  product: string;
  minQuantity: string;
  priceMinor: number;
};

export type LinePrice = {
  product: string;
  priceMinor: number | null;
  source: 'price_list' | 'product' | 'parent' | null;
  priceList: string | null;
  minQuantity: string | null;
  unit: string;
  taxCode: string | null;
};

export type VariantResult = { created: { '@id': string; id: string; name: string; sku: string | null }[]; existing: number };

const wsId = () => readAuth(WORKSPACE_STORAGE_KEY);
const strip = (iri: string) => iri.replace(/^\/v1/, '');
const MERGE = { headers: { 'Content-Type': 'application/merge-patch+json' } };

export async function createVariants(product: string, axes: { attribute: string; options: string[] }[]): Promise<VariantResult> {
  const r = await api.post<VariantResult>('/product_variants', { product, axes });
  return r.data;
}

export async function fetchPriceLists(): Promise<PriceList[]> {
  const r = await api.get<{ member: PriceList[] }>('/price_lists', { params: { workspace: wsId() } });
  return r.data.member;
}

export async function savePriceList(list: Partial<PriceList>): Promise<PriceList> {
  const { '@id': iri, id, ...body } = list;
  void id;
  if (iri) return (await api.patch<PriceList>(strip(iri), body, MERGE)).data;
  return (await api.post<PriceList>('/price_lists', { ...body, workspace: `/v1/workspaces/${wsId()}` })).data;
}

export async function fetchPriceListEntries(priceList: string): Promise<PriceListEntry[]> {
  const r = await api.get<{ member: PriceListEntry[] }>('/price_list_entries', { params: { priceList: priceList.split('/').pop() } });
  return r.data.member;
}

export async function savePriceListEntry(entry: Partial<PriceListEntry>): Promise<PriceListEntry> {
  const { '@id': iri, id, ...body } = entry;
  void id;
  if (iri) return (await api.patch<PriceListEntry>(strip(iri), body, MERGE)).data;
  return (await api.post<PriceListEntry>('/price_list_entries', body)).data;
}

export async function deletePriceListEntry(iri: string): Promise<void> {
  await api.delete(strip(iri));
}

export async function fetchLinePrices(params: {
  products: string[];
  customer?: string | null;
  currency: string;
  quantity?: string;
  date?: string | null;
}): Promise<LinePrice[]> {
  const r = await api.get<{ member: LinePrice[] }>('/product_prices', {
    params: {
      workspace: wsId(),
      products: params.products.map((p) => p.split('/').pop()),
      customer: params.customer ? params.customer.split('/').pop() : undefined,
      currency: params.currency,
      quantity: params.quantity ?? '1',
      date: params.date ?? undefined,
    },
  });
  return r.data.member;
}

/** "12,50" / "12.5" → 1250; empty → null; invalid → NaN. */
export function parseMoney(raw: string): number | null {
  const s = raw.trim().replace(/\s/g, '');
  if (s === '') return null;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  if (!/^-?\d+(\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  return Math.round(Number(normalized) * 100);
}
