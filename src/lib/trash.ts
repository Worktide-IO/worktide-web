import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@tanstack/react-query';

import { api } from '@/lib/api';

/** One soft-deleted record as `GET /v1/trash` returns it. */
export type TrashItem = {
  type: string;
  id: string;
  label: string;
  deletedAt: string | null;
  deletedBy: { id: string; name: string } | null;
};

export type TrashResponse = {
  items: TrashItem[];
  total: number;
  counts: Record<string, number>;
};

/** The API caps one listing at 500 records; the page says so when more exist. */
export const TRASH_LIMIT = 500;

/**
 * The workspace trash. `forbidden` is a normal state, not an error: only
 * holders of `trash.restore` (owner/admin by default) may open it.
 */
export function useTrash() {
  const query = useQuery({
    queryKey: ['trash'],
    queryFn: async () => (await api.get<TrashResponse>('/trash', { params: { limit: TRASH_LIMIT } })).data,
    retry: (count, error) => httpStatus(error) !== 403 && count < 2,
  });

  return { ...query, forbidden: httpStatus(query.error) === 403 };
}

export function useRestoreFromTrash() {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async (item: TrashItem) =>
      (await api.post<TrashItem>(`/trash/${item.type}/${item.id}/restore`)).data,
    onSuccess: () => client.invalidateQueries(),
  });
}

export function httpStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } } | null)?.response?.status;
}

/** The problem detail the API sent, or undefined when there is none. */
export function apiDetail(error: unknown): string | undefined {
  const data = (error as { response?: { data?: { detail?: string; description?: string } } } | null)?.response?.data;

  return data?.detail || data?.description || undefined;
}
