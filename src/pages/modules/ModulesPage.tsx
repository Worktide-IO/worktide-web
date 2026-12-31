import { useTranslation } from 'react-i18next';
import { Boxes, Loader2 } from 'lucide-react';
import * as Icons from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useWorkspaceRole } from '@/hooks/useWorkspaceRole';
import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import {
  MODULES,
  requiredBy,
  useWorkspaceModules,
  type ModuleInfo,
  type WorkspaceModuleCode,
} from '@/lib/modules';
import { intlLocale } from '@/lib/intl';

/**
 * Settings → Module: switch the ERP modules of the active workspace on or off.
 *
 * Dependencies are explained in place instead of failing on save: a switch
 * whose required modules are off, or whose module is still needed by another
 * one, is disabled and says why. The API enforces the same rules (422) and
 * the permission (`workspace.manage_settings`, 403); the role check here only
 * decides whether the switches are offered at all.
 */
export function ModulesPage() {
  const { t } = useTranslation();
  const { rows, isEnabled, isLoading, refresh } = useWorkspaceModules();
  const { isAdmin, isLoading: roleLoading } = useWorkspaceRole();
  const [busy, setBusy] = useState<WorkspaceModuleCode | null>(null);
  const label = (code: WorkspaceModuleCode) => t(`module.${code}.name`);

  const toggle = async (module: ModuleInfo, next: boolean) => {
    setBusy(module.code);
    try {
      const existing = rows.find((r) => r.code === module.code);
      if (existing?.id) {
        await api.patch(
          `/workspace_modules/${existing.id}`,
          { enabled: next },
          { headers: { 'Content-Type': 'application/merge-patch+json' } },
        );
      } else {
        await api.post('/workspace_modules', {
          workspace: `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}`,
          code: module.code,
          enabled: next,
        });
      }
      toast.success(t(next ? 'module.toast_enabled' : 'module.toast_disabled', { name: label(module.code) }));
      refresh();
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast.error(detail ?? t('module.toast_failed'));
    } finally {
      setBusy(null);
    }
  };

  /** Why this switch cannot be flipped right now, or null if it can. */
  const blocker = (module: ModuleInfo): string | null => {
    if (!isAdmin) return t('module.admin_only');
    if (isEnabled(module.code)) {
      const dependents = requiredBy(module.code).filter(isEnabled);
      return dependents.length
        ? t('module.needed_by', { modules: dependents.map(label).join(', ') })
        : null;
    }
    const missing = module.requires.filter((c) => !isEnabled(c));
    return missing.length ? t('module.requires', { modules: missing.map(label).join(', ') }) : null;
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-2xl">
          <Boxes className="size-6 text-muted-foreground" />
          {t('module.heading')}
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">{t('module.intro')}</p>
      </div>

      {isLoading || roleLoading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {MODULES.map((m) => (
            <Skeleton key={m.code} className="h-28 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {MODULES.map((module) => {
            const Icon = (Icons as unknown as Record<string, Icons.LucideIcon>)[module.icon] ?? Boxes;
            const on = isEnabled(module.code);
            const reason = blocker(module);
            const row = rows.find((r) => r.code === module.code);
            return (
              <Card key={module.code} className={on ? 'border-primary/40' : undefined}>
                <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
                  <div className="space-y-1">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Icon className="size-4 text-muted-foreground" />
                      {label(module.code)}
                    </CardTitle>
                    <CardDescription>{t(`module.${module.code}.description`)}</CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    {busy === module.code ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
                    <Switch
                      checked={on}
                      disabled={reason !== null || busy !== null}
                      onCheckedChange={(v) => void toggle(module, v)}
                      aria-label={label(module.code)}
                    />
                  </div>
                </CardHeader>
                <CardContent className="space-y-1 text-xs text-muted-foreground">
                  {reason && reason !== t('module.admin_only') ? <p>{reason}</p> : null}
                  {on && row?.enabledAt ? (
                    <p>
                      {t('module.enabled_since', {
                        date: new Date(row.enabledAt).toLocaleDateString(intlLocale(), { dateStyle: 'medium' }),
                      })}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
      {!roleLoading && !isAdmin ? <p className="text-sm text-muted-foreground">{t('module.admin_only')}</p> : null}
    </div>
  );
}
