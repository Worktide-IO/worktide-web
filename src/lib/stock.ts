import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';

/**
 * Stock (module `inventory`, ERP E5b): warehouses, the stock journal and the
 * stock list. Typed by hand; mirrors App\Entity\Warehouse, StockMovement and
 * StockController.
 */

export type Warehouse = {
  '@id': string;
  id: string;
  name: string;
  code: string;
  isDefault: boolean;
  active: boolean;
};

export type StockMovementReason = 'opening' | 'receipt' | 'delivery' | 'return' | 'transfer' | 'adjustment' | 'stocktake';

export type StockMovement = {
  '@id': string;
  product: string;
  warehouse: string;
  quantity: string;
  levelAfter: string;
  reason: StockMovementReason;
  bookedOn: string;
  transferId?: string | null;
  note?: string | null;
  createdAt?: string;
};

export type StockRow = {
  product: string;
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  total: string;
  /** What posted orders still have open. */
  reserved: string;
  /** total − reserved; negative = back order. */
  available: string;
  /** Still expected from posted purchase orders (E6b). */
  onOrder: string;
  /** warehouse IRI → level */
  levels: Record<string, string>;
};

/** What a person books by hand; deliveries and stocktakes come from documents. */
export type BookingKind = 'receipt' | 'return' | 'adjustment' | 'transfer';

export const BOOKING_KINDS: BookingKind[] = ['receipt', 'return', 'transfer', 'adjustment'];

/** Capability per kind, as StockMovementReason::capability() on the API. */
export function capabilityFor(kind: BookingKind): 'inventory.book' | 'inventory.adjust' {
  return kind === 'adjustment' ? 'inventory.adjust' : 'inventory.book';
}

const wsId = () => readAuth(WORKSPACE_STORAGE_KEY);
const wsIri = () => `/v1/workspaces/${wsId()}`;
const strip = (iri: string) => iri.replace(/^\/v1/, '');

/**
 * A quantity as typed (German or English decimal mark) → API string with a
 * dot; null when it is not a number with at most four decimals.
 */
export function parseQuantity(raw: string): string | null {
  const s = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d{1,11}(\.\d{1,4})?$/.test(s)) return null;
  return s;
}

/** "12.5000" → "12,5" in German; trailing zeros dropped, up to four decimals. */
export function formatQuantity(q: string | number | null | undefined, locale = 'de-DE'): string {
  const n = typeof q === 'number' ? q : Number(q ?? 0);
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(n);
}

export async function fetchWarehouses(): Promise<Warehouse[]> {
  const r = await api.get<{ member: Warehouse[] }>('/warehouses', { params: { workspace: wsId() } });
  return r.data.member;
}

export async function saveWarehouse(w: Partial<Warehouse>): Promise<Warehouse> {
  const body = { name: w.name, code: w.code, isDefault: w.isDefault ?? false, active: w.active ?? true };
  if (w['@id']) {
    const r = await api.patch<Warehouse>(strip(w['@id']), body, { headers: { 'Content-Type': 'application/merge-patch+json' } });
    return r.data;
  }
  const r = await api.post<Warehouse>('/warehouses', { ...body, workspace: wsIri() });
  return r.data;
}

/** The overview row of one article: total, reserved, available. */
export async function fetchStockRow(productIri: string): Promise<StockRow | null> {
  const r = await api.get<{ member: StockRow[] }>('/stock_overview', { params: { workspace: wsId(), product: productIri, itemsPerPage: 1 } });
  return r.data.member[0] ?? null;
}

export async function fetchStockOverview(q: string, page: number, itemsPerPage = 50): Promise<{ member: StockRow[]; totalItems: number }> {
  const r = await api.get<{ member: StockRow[]; totalItems: number }>('/stock_overview', { params: { workspace: wsId(), q: q || undefined, page, itemsPerPage } });
  return r.data;
}

export type StockLevel = { '@id': string; product: string; warehouse: string; quantity: string };

export async function fetchLevels(productIri: string): Promise<StockLevel[]> {
  const r = await api.get<{ member: StockLevel[] }>('/stock_levels', { params: { product: productIri.split('/').pop() } });
  return r.data.member;
}

export async function fetchMovements(productIri: string, itemsPerPage = 20): Promise<StockMovement[]> {
  const r = await api.get<{ member: StockMovement[] }>('/stock_movements', { params: { product: productIri.split('/').pop(), itemsPerPage } });
  return r.data.member;
}

export type Booking = {
  kind: BookingKind;
  product: string;
  quantity: string;
  warehouse?: string | null;
  from?: string;
  to?: string;
  note?: string;
  bookedOn?: string;
};

export async function bookStock(b: Booking): Promise<{ movements: StockMovement[]; stockQty: string }> {
  const common = { workspace: wsIri(), product: b.product, quantity: b.quantity, note: b.note || undefined, bookedOn: b.bookedOn || undefined };
  const r =
    b.kind === 'transfer'
      ? await api.post('/stock_transfers', { ...common, from: b.from, to: b.to })
      : await api.post('/stock_movements', { ...common, reason: b.kind, warehouse: b.warehouse || undefined });
  return r.data as { movements: StockMovement[]; stockQty: string };
}
