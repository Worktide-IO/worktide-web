import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';

const wsIri = () => `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}`;

/**
 * Purchasing (module `purchasing`, ERP E6). Typed by hand; mirrors
 * App\Entity\SupplierProduct.
 */

export type SupplierProduct = {
  '@id': string;
  id: string;
  product: string;
  /** Partner IRI; the partner is marked as supplier. */
  supplier: string;
  supplierSku: string | null;
  purchasePriceNet: string | null;
  currency: string;
  minOrderQuantity: string | null;
  packSize: string | null;
  leadTimeDays: number | null;
  preferred: boolean;
};

export type SupplierProductInput = Omit<SupplierProduct, '@id' | 'id'>;

export async function fetchSupplierProducts(productIri: string): Promise<SupplierProduct[]> {
  const r = await api.get<{ member: SupplierProduct[] }>('/supplier_products', { params: { product: productIri } });
  return r.data.member;
}

export async function saveSupplierProduct(input: SupplierProductInput, id?: string): Promise<SupplierProduct> {
  if (id) {
    return (await api.patch<SupplierProduct>(`/supplier_products/${id}`, input, { headers: { 'Content-Type': 'application/merge-patch+json' } })).data;
  }
  return (await api.post<SupplierProduct>('/supplier_products', input)).data;
}

export async function deleteSupplierProduct(id: string): Promise<void> {
  await api.delete(`/supplier_products/${id}`);
}

/** One article of the reorder proposal (E6c). */
export type ReorderLine = {
  product: string;
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  total: string;
  reserved: string;
  available: string;
  onOrder: string;
  reorderPoint: string;
  reorderQuantity: string | null;
  /** Proposed: order quantity or gap, the supplier's minimum, whole packs. */
  quantity: string;
  supplierProduct: {
    supplierSku: string | null;
    purchasePriceNet: string | null;
    currency: string;
    minOrderQuantity: string | null;
    packSize: string | null;
    leadTimeDays: number | null;
  } | null;
};

export type ReorderGroup = {
  /** Null: articles without a (preferred or only) supplier. */
  supplier: { '@id': string; id: string; name: string } | null;
  lines: ReorderLine[];
};

export async function fetchReorderProposal(): Promise<ReorderGroup[]> {
  const r = await api.get<{ groups: ReorderGroup[] }>('/reorder_proposal', { params: { workspace: wsIri() } });
  return r.data.groups;
}

export type CreatedOrder = { '@id': string; id: string; supplierName: string | null; lineCount: number };

export async function createReorderOrders(lines: { product: string; quantity: string }[]): Promise<CreatedOrder[]> {
  const r = await api.post<{ orders: CreatedOrder[] }>('/reorder_proposal/orders', { workspace: wsIri(), lines });
  return r.data.orders;
}

/** Close a purchase order whose rest will not come (E6c); reopen undoes it. */
export async function setPurchaseOrderClosed(id: string, closed: boolean): Promise<void> {
  await api.post(`/business_documents/${id}/${closed ? 'close' : 'reopen'}`, {});
}
