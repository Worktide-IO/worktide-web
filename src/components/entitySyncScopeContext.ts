import { createContext, useContext } from 'react';

import type { EntitySyncJsonld } from '@/api/types/entitySync/Jsonld';
import type { Row } from '@/lib/refine';

// Context + hook for EntitySyncScope.tsx, kept in a non-component module so the
// provider file stays Fast-Refresh friendly.
export type EntitySyncScopeValue = {
  byKey: Record<string, Row<EntitySyncJsonld>[]>;
};

export const EntitySyncScopeContext = createContext<EntitySyncScopeValue | null>(null);

export function useEntitySyncScope(): EntitySyncScopeValue | null {
  return useContext(EntitySyncScopeContext);
}
