import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';

/**
 * Dunning (module `payments`, ERP E4c). Typed by hand; mirrors
 * App\Entity\DunningLevel and DunningController.
 */
export type DunningLevel = {
  '@id': string;
  id: string;
  level: number;
  name: string;
  daysAfter: number;
  feeMinor: number;
  paymentDays: number;
  introText: string;
  active: boolean;
};

export type DunningProposal = {
  invoice: {
    '@id': string;
    id: string;
    number: string | null;
    documentDate: string;
    dueDate: string | null;
    currency: string;
    grossMinor: number;
    openMinor: number;
    dunnedLevel: number;
    dunnedOn: string | null;
  };
  customer: { '@id': string; name: string } | null;
  level: { '@id': string; level: number; name: string; feeMinor: number };
  daysOverdue: number;
  /** A drafted notice waiting to be posted. */
  draft: string | null;
};

export type DunningResult = {
  invoice: string;
  notice?: { '@id': string; id: string; number: string | null; status: string; totalMinor: number | null };
  error?: string;
};

const workspace = (): string => `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}`;

export async function fetchDunningProposals(): Promise<DunningProposal[]> {
  const r = await api.get<{ items: DunningProposal[] }>('/dunning_proposals', { params: { workspace: readAuth(WORKSPACE_STORAGE_KEY) } });
  return r.data.items;
}

/** Drafts (and, with post, posts) one notice per invoice; each invoice succeeds or fails on its own. */
export async function createDunningNotices(invoices: string[], post: boolean): Promise<{ created: number; results: DunningResult[] }> {
  // 422 when none was created: the results still say why, per invoice.
  const r = await api.post<{ created: number; results: DunningResult[] }>(
    '/dunning_notices',
    { workspace: workspace(), invoices, post },
    { validateStatus: (s) => s === 201 || s === 422 },
  );
  return r.data;
}

export async function fetchDunningLevels(): Promise<DunningLevel[]> {
  const r = await api.get<{ member: DunningLevel[] }>('/dunning_levels', { params: { workspace: readAuth(WORKSPACE_STORAGE_KEY) } });
  return r.data.member;
}

export type DunningLevelInput = Omit<DunningLevel, '@id' | 'id'>;

export async function saveDunningLevel(id: string | null, input: DunningLevelInput): Promise<void> {
  if (id) {
    await api.patch(`/dunning_levels/${id}`, input, { headers: { 'Content-Type': 'application/merge-patch+json' } });
  } else {
    await api.post('/dunning_levels', { ...input, workspace: workspace() });
  }
}
