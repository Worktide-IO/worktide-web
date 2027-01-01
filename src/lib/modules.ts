import { useInvalidate, useList } from '@refinedev/core';
import type { HydraItemBaseSchema } from '@/api/types/HydraItemBaseSchema.ts';

import { readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import type { Row } from '@/lib/refine';

/**
 * ERP modules a workspace can switch on — mirror of the API enum
 * App\Entity\Enum\WorkspaceModuleCode (docs/erp-plan.md, section 2.1).
 * The dependency list must match WorkspaceModuleCode::requires(); the API
 * enforces it, the SPA only uses it to explain why a switch is disabled.
 */
export type WorkspaceModuleCode =
  | 'sales'
  | 'einvoice'
  | 'payments'
  | 'accounting_export'
  | 'inventory'
  | 'purchasing'
  | 'commerce'
  | 'billing_services';

export type ModuleInfo = {
  code: WorkspaceModuleCode;
  requires: WorkspaceModuleCode[];
  /** Lucide icon name. */
  icon: string;
};

/** In display order: strand A (documents, money) first, then strand B (goods, channels). */
export const MODULES: ModuleInfo[] = [
  { code: 'sales', requires: [], icon: 'FileText' },
  { code: 'einvoice', requires: ['sales'], icon: 'FileCode' },
  { code: 'payments', requires: ['sales'], icon: 'Banknote' },
  { code: 'accounting_export', requires: ['sales'], icon: 'FileOutput' },
  { code: 'billing_services', requires: ['sales'], icon: 'Clock' },
  { code: 'inventory', requires: [], icon: 'Warehouse' },
  { code: 'purchasing', requires: ['inventory'], icon: 'Truck' },
  { code: 'commerce', requires: ['sales', 'inventory'], icon: 'Store' },
];

export function requiredBy(code: WorkspaceModuleCode): WorkspaceModuleCode[] {
  return MODULES.filter((m) => m.requires.includes(code)).map((m) => m.code);
}

export type WorkspaceModuleJsonld = HydraItemBaseSchema & {
  id?: string;
  code: WorkspaceModuleCode;
  enabled: boolean;
  enabledAt?: string | null;
  enabledBy?: string | null;
};

/**
 * Module rows of the active workspace. No row means "off". `isEnabled`
 * answers for one module; use it to hide ERP navigation and pages.
 */
export function useWorkspaceModules(): {
  rows: Row<WorkspaceModuleJsonld>[];
  isEnabled: (code: WorkspaceModuleCode) => boolean;
  isLoading: boolean;
  refresh: () => void;
} {
  const invalidate = useInvalidate();
  const wsId = readAuth(WORKSPACE_STORAGE_KEY);
  const { result, query } = useList<Row<WorkspaceModuleJsonld>>({
    resource: 'workspace_modules',
    pagination: { mode: 'off' },
    filters: wsId ? [{ field: 'workspace', operator: 'eq', value: `/v1/workspaces/${wsId}` }] : [],
    queryOptions: { enabled: Boolean(wsId) },
  });
  const rows = result?.data ?? [];

  return {
    rows,
    isEnabled: (code) => rows.some((r) => r.code === code && r.enabled),
    isLoading: query.isLoading,
    refresh: () => void invalidate({ resource: 'workspace_modules', invalidates: ['list'] }),
  };
}
