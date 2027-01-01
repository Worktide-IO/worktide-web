import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';

/**
 * Stocktakes (module `inventory`, ERP E5d). Mirrors StocktakeController:
 * a count of one warehouse, posted as differences against the stock at
 * posting time.
 */

export type Stocktake = {
  id: string;
  warehouse: string;
  warehouseName: string;
  status: 'draft' | 'posted';
  note: string | null;
  countedOn: string | null;
  createdAt: string;
  createdBy: string | null;
  postedAt: string | null;
  postedBy: string | null;
  lines: number;
  counted: number;
};

export type StocktakeLine = {
  id: string;
  product: string;
  name: string;
  sku: string | null;
  unit: string;
  /** Level when the count started. */
  expected: string;
  /** Level now. */
  current: string;
  counted: string | null;
  /** Draft: counted − current; posted: what was booked. */
  difference: string | null;
};

export type LineFilter = 'all' | 'uncounted' | 'differences' | 'moved';
export const LINE_FILTERS: LineFilter[] = ['all', 'uncounted', 'differences', 'moved'];

const wsId = () => readAuth(WORKSPACE_STORAGE_KEY);

export async function fetchStocktakes(): Promise<Stocktake[]> {
  const r = await api.get<{ member: Stocktake[] }>('/stocktakes', { params: { workspace: wsId() } });
  return r.data.member;
}

export async function startStocktake(warehouse: string, note: string): Promise<Stocktake> {
  const r = await api.post<Stocktake>('/stocktakes', { workspace: `/v1/workspaces/${wsId()}`, warehouse, note: note || null });
  return r.data;
}

export async function fetchStocktake(id: string): Promise<Stocktake> {
  return (await api.get<Stocktake>(`/stocktakes/${id}`)).data;
}

export async function fetchStocktakeLines(id: string, show: LineFilter, q: string, page: number, itemsPerPage = 50): Promise<{ member: StocktakeLine[]; totalItems: number }> {
  const r = await api.get<{ member: StocktakeLine[]; totalItems: number }>(`/stocktakes/${id}/lines`, { params: { show, q: q || undefined, page, itemsPerPage } });
  return r.data;
}

export async function countLine(lineId: string, counted: string | null): Promise<void> {
  await api.patch(`/stocktake_lines/${lineId}`, { counted }, { headers: { 'Content-Type': 'application/json' } });
}

export async function refreshStocktake(id: string): Promise<Stocktake & { added: number }> {
  return (await api.post<Stocktake & { added: number }>(`/stocktakes/${id}/refresh`, {})).data;
}

export async function postStocktake(id: string, countedOn: string, uncountedAsZero: boolean): Promise<Stocktake & { movements: number }> {
  return (await api.post<Stocktake & { movements: number }>(`/stocktakes/${id}/post`, { countedOn, uncountedAsZero })).data;
}

export async function discardStocktake(id: string): Promise<void> {
  await api.delete(`/stocktakes/${id}`);
}
