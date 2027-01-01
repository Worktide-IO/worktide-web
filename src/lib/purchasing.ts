import { api } from '@/lib/api';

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
