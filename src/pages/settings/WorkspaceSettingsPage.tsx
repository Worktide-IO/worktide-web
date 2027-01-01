import { useList, useOne, useUpdate } from '@refinedev/core';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { toast } from 'sonner';

import type { ProjectJsonld } from '@/api/types/project/Jsonld';
import type { TaskJsonld } from '@/api/types/task/Jsonld';
import type { WorkspaceJsonld } from '@/api/types/workspace/Jsonld';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { resetI18nProfileCache } from '@/lib/languages';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { WorkspaceTagsCard } from '@/components/WorkspaceTagsCard';
import { WorkspaceChannelsCard } from '@/components/WorkspaceChannelsCard';
import { WorkspaceTrackersCard } from '@/components/WorkspaceTrackersCard';
import { WorkspaceWorkflowsCard } from '@/components/WorkspaceWorkflowsCard';
import { WorkspacePriorityScoringCard } from '@/components/WorkspacePriorityScoringCard';
import { WORKSPACE_STORAGE_KEY } from '@/lib/api';
import type { Row } from '@/lib/refine';

import { SettingsLayout } from './SettingsLayout';

const LOCALES = [
  { value: 'de', label: 'Deutsch (de)' },
  { value: 'en', label: 'English (en)' },
  { value: 'fr', label: 'Français (fr)' },
];

// Curated short list of zones — covers most agency setups; "Europe/Berlin"
// is the seed default. Full IANA-list would be 400+ entries.
const TIMEZONES = [
  'Europe/Berlin',
  'Europe/Vienna',
  'Europe/Zurich',
  'Europe/London',
  'Europe/Madrid',
  'America/New_York',
  'America/Los_Angeles',
  'Asia/Tokyo',
  'UTC',
];

/**
 * `/settings/workspace` — workspace-level configuration for the active
 * tenant. The save call hits PATCH /v1/workspaces/{id} which is guarded
 * by the WorkspaceVoter (EDIT permission); non-admins see a 403 toast.
 *
 * The id is taken from localStorage (`wt.workspace`), the same key the
 * axios interceptor uses to stamp X-Workspace-Id — single source of truth.
 */
export function WorkspaceSettingsPage() {
  const { t } = useTranslation();
  return (
    <SettingsLayout>
      <div>
        <h2 className="text-2xl">Workspace</h2>
        <p className="text-sm text-muted-foreground">
          {t('ws_settings.subtitle')}
        </p>
      </div>
      <WorkspaceForm />
      <WorkspaceSecurityCard />
      <WorkspaceProjectNumberCard />
      <WorkspaceTagsCard />
      <WorkspaceTrackersCard />
      <WorkspaceWorkflowsCard />
      <WorkspacePriorityScoringCard />
      <WorkspaceChannelsCard />
      <WorkspaceStats />
    </SettingsLayout>
  );
}

function WorkspaceForm() {
  const { t } = useTranslation();
  const stored = typeof window !== 'undefined' ? localStorage.getItem(WORKSPACE_STORAGE_KEY) : null;
  // If the user logged in before the workspace was persisted (or cleared
  // their storage), fall back to the first workspace the API returns —
  // same pattern WorkspaceSwitcher uses to pick a default.
  const { result: workspaces } = useList<Row<WorkspaceJsonld>>({
    resource: 'workspaces',
    pagination: { mode: 'off' },
    queryOptions: { enabled: !stored },
  });
  const id = stored ?? workspaces?.data?.[0]?.id ?? null;

  const { result: workspace, query } = useOne<Row<WorkspaceJsonld>>({
    resource: 'workspaces',
    id: id ?? '',
    queryOptions: { enabled: Boolean(id) },
  });
  const { mutate: update, mutation } = useUpdate<Row<WorkspaceJsonld>>();
  const saving = mutation.isPending;

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [locale, setLocale] = useState('de');
  const [timezone, setTimezone] = useState('Europe/Berlin');

  const [syncedFrom, setSyncedFrom] = useState<typeof workspace | null>(null);
  if (workspace && workspace !== syncedFrom) {
    setSyncedFrom(workspace);
    setName(workspace.name ?? '');
    setSlug(workspace.slug ?? '');
    setLocale(workspace.locale ?? 'de');
    setTimezone(workspace.timezone ?? 'Europe/Berlin');
  }

  if (!id) {
    return (
      <Card>
        <CardContent>
          <p className="text-sm text-destructive">
            {t('ws_settings.no_active_workspace')}
          </p>
        </CardContent>
      </Card>
    );
  }
  if (query.isLoading || !workspace) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('ws_settings.master_data')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-40" />
        </CardContent>
      </Card>
    );
  }

  const dirty =
    name !== (workspace.name ?? '') ||
    slug !== (workspace.slug ?? '') ||
    locale !== (workspace.locale ?? 'de') ||
    timezone !== (workspace.timezone ?? 'Europe/Berlin');

  const handleSave = () => {
    update(
      {
        resource: 'workspaces',
        id,
        values: { name, slug, locale, timezone },
        successNotification: false,
      },
      {
        onSuccess: () => {
          // The workspace locale feeds the resolved display language for users
          // without a personal preference — drop the i18n cache so the change
          // applies immediately instead of only after a reload.
          resetI18nProfileCache();
          toast.success(t('toast.workspace_saved'));
        },
        onError: (err) => {
          const status = (err as { response?: { status?: number } })?.response?.status;
          toast.error(
            status === 403
              ? t('perm.workspace')
              : 'Konnte nicht speichern.',
          );
        },
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('ws_settings.master_data')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="ws-name">Name</Label>
          <Input id="ws-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ws-slug">Slug</Label>
          <Input
            id="ws-slug"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            className="font-mono"
          />
          <p className="text-xs text-muted-foreground">
            {t('ws_settings.slug_hint')}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t('ws_settings.language')}</Label>
            <Select value={locale} onValueChange={setLocale}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOCALES.map((l) => (
                  <SelectItem key={l.value} value={l.value}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{t('ws_settings.timezone')}</Label>
            <Select value={timezone} onValueChange={setTimezone}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIMEZONES.map((tz) => (
                  <SelectItem key={tz} value={tz}>
                    {tz}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div>
          <Button type="button" onClick={handleSave} disabled={saving || !dirty}>
            {saving ? t('ws_settings.saving') : t('action.save')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * "Sicherheit" card — workspace-admin override for the access-token
 * TTL. Empty input means "inherit Lexik default (3600s)". Backend's
 * JwtWorkspaceTtlSubscriber walks every workspace a user belongs to and
 * picks the strictest value, so even users in multiple workspaces are
 * covered safely.
 *
 * Refresh-token TTL stays workspace-agnostic (gesdinet wires it as a
 * service constructor arg; runtime override would be a bigger change).
 * We show it read-only with a hint.
 */
function WorkspaceSecurityCard() {
  const { t } = useTranslation();
  const stored = typeof window !== 'undefined' ? localStorage.getItem(WORKSPACE_STORAGE_KEY) : null;
  const { result: workspaces } = useList<Row<WorkspaceJsonld>>({
    resource: 'workspaces',
    pagination: { mode: 'off' },
    queryOptions: { enabled: !stored },
  });
  const id = stored ?? workspaces?.data?.[0]?.id ?? null;
  const { result: workspace, query } = useOne<Row<WorkspaceJsonld> & { settings?: Record<string, unknown> | null }>({
    resource: 'workspaces',
    id: id ?? '',
    queryOptions: { enabled: Boolean(id) },
  });
  const { mutate: update, mutation } = useUpdate<Row<WorkspaceJsonld>>();
  const saving = mutation.isPending;

  const [accessSeconds, setAccessSeconds] = useState<string>('');
  const initial = (() => {
    const s = workspace?.settings as { sessionTtl?: { access?: number | null } } | null | undefined;
    const v = s?.sessionTtl?.access;
    return typeof v === 'number' && v > 0 ? String(v) : '';
  })();
  const [syncedFrom, setSyncedFrom] = useState<string | null>(null);
  if ((workspace?.id ?? null) !== syncedFrom) {
    setSyncedFrom(workspace?.id ?? null);
    setAccessSeconds(initial);
  }

  if (!id || query.isLoading || !workspace) {
    return null;
  }

  const dirty = accessSeconds !== initial;
  const handleSave = () => {
    const parsed = accessSeconds.trim() === '' ? null : Number(accessSeconds);
    if (parsed !== null && (!Number.isInteger(parsed) || parsed < 60 || parsed > 3600)) {
      toast.error(t('toast.access_ttl_range'));
      return;
    }
    const prev = (workspace.settings as Record<string, unknown> | null | undefined) ?? {};
    const prevTtl = (prev['sessionTtl'] as Record<string, unknown> | undefined) ?? {};
    const nextSettings = {
      ...prev,
      sessionTtl: { ...prevTtl, access: parsed },
    };
    update(
      {
        resource: 'workspaces',
        id,
        values: { settings: nextSettings },
        successNotification: false,
      },
      {
        onSuccess: () =>
          toast.success(
            parsed
              ? `Access-Token-Lifetime auf ${parsed}s gesetzt.`
              : 'Workspace-Override entfernt — Lexik-Default (1 h) gilt wieder.',
          ),
        onError: (err) => {
          const status = (err as { response?: { status?: number } })?.response?.status;
          toast.error(
            status === 403
              ? t('perm.security')
              : 'Konnte nicht speichern.',
          );
        },
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('ws_settings.security')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="ws-access-ttl">{t('ws_settings.access_ttl_label')}</Label>
          <Input
            id="ws-access-ttl"
            type="number"
            min={60}
            max={3600}
            step={60}
            placeholder={t('ws_settings.access_ttl_placeholder')}
            value={accessSeconds}
            onChange={(e) => setAccessSeconds(e.target.value)}
            className="max-w-xs"
          />
          <p className="text-xs text-muted-foreground">
            {t('ws_settings.access_ttl_hint')}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label className="text-muted-foreground">
            {t('ws_settings.refresh_ttl_label')}
          </Label>
          <p className="text-sm">
            {t('ws_settings.refresh_ttl_value')} <span className="text-xs text-muted-foreground">{t('ws_settings.refresh_ttl_global')} <code className="font-mono">gesdinet_jwt_refresh_token.yaml</code></span>
          </p>
        </div>
        <div>
          <Button type="button" onClick={handleSave} disabled={saving || !dirty}>
            {saving ? t('ws_settings.saving') : t('action.save')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * "Projektnummer" card — workspace-wide template for auto-filled
 * Project.number values. Leer = kein Auto-Fill, Admins müssen pro
 * Projekt selbst eine Nummer eingeben (oder nicht). Manuelle Override
 * funktioniert weiterhin, Pattern ist Convenience.
 */
function WorkspaceProjectNumberCard() {
  const { t } = useTranslation();
  const stored = typeof window !== 'undefined' ? localStorage.getItem(WORKSPACE_STORAGE_KEY) : null;
  const { result: workspaces } = useList<Row<WorkspaceJsonld>>({
    resource: 'workspaces',
    pagination: { mode: 'off' },
    queryOptions: { enabled: !stored },
  });
  const id = stored ?? workspaces?.data?.[0]?.id ?? null;
  const { result: workspace, query } = useOne<Row<WorkspaceJsonld> & { settings?: Record<string, unknown> | null }>({
    resource: 'workspaces',
    id: id ?? '',
    queryOptions: { enabled: Boolean(id) },
  });
  const { mutate: update, mutation } = useUpdate<Row<WorkspaceJsonld>>();
  const saving = mutation.isPending;

  const initial = (() => {
    const s = workspace?.settings as { projectNumber?: { pattern?: string | null } } | null | undefined;
    return s?.projectNumber?.pattern ?? '';
  })();
  const [pattern, setPattern] = useState<string>('');
  const [syncedFrom, setSyncedFrom] = useState<string | null>(null);
  if ((workspace?.id ?? null) !== syncedFrom) {
    setSyncedFrom(workspace?.id ?? null);
    setPattern(initial);
  }

  if (!id || query.isLoading || !workspace) {
    return null;
  }

  const dirty = pattern !== initial;
  const handleSave = () => {
    const value = pattern.trim() === '' ? null : pattern.trim();
    const prev = (workspace.settings as Record<string, unknown> | null | undefined) ?? {};
    const prevPn = (prev['projectNumber'] as Record<string, unknown> | undefined) ?? {};
    const nextSettings = {
      ...prev,
      projectNumber: { ...prevPn, pattern: value },
    };
    update(
      {
        resource: 'workspaces',
        id,
        values: { settings: nextSettings },
        successNotification: false,
      },
      {
        onSuccess: () =>
          toast.success(
            value
              ? `Pattern gespeichert: "${value}".`
              : 'Pattern entfernt — neue Projekte bekommen keine Auto-Nummer mehr.',
          ),
        onError: (err) => {
          const status = (err as { response?: { status?: number } })?.response?.status;
          toast.error(
            status === 403
              ? t('perm.pattern')
              : 'Konnte nicht speichern.',
          );
        },
      },
    );
  };

  // Live preview using "now" for date placeholders + a faux seq=42.
  const preview = (() => {
    if (pattern.trim() === '') return t('ws_settings.preview_disabled');
    const now = new Date();
    return pattern
      .replace(/\{YEAR\}/g, String(now.getFullYear()))
      .replace(/\{YEAR2\}/g, String(now.getFullYear()).slice(-2))
      .replace(/\{MONTH\}/g, String(now.getMonth() + 1).padStart(2, '0'))
      .replace(/\{CUSTOMER_KEY\}/g, 'ACME')
      .replace(/\{SEQ(?::(\d+))?\}/g, (_, w?: string) =>
        w ? '42'.padStart(Number(w), '0') : '42',
      );
  })();

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('ws_settings.project_number')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="ws-project-number-pattern">Pattern</Label>
          <Input
            id="ws-project-number-pattern"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder={t('ws_settings.pattern_placeholder')}
            className="font-mono max-w-md"
          />
          <p className="text-xs text-muted-foreground">
            {t('ws_settings.placeholders_label')}{' '}
            <code className="font-mono">{'{YEAR}'}</code>,{' '}
            <code className="font-mono">{'{YEAR2}'}</code>,{' '}
            <code className="font-mono">{'{MONTH}'}</code>,{' '}
            <code className="font-mono">{'{SEQ}'}</code> {t('ws_settings.or')}{' '}
            <code className="font-mono">{'{SEQ:3}'}</code> {t('ws_settings.with_width')}{' '}
            <code className="font-mono">{'{CUSTOMER_KEY}'}</code>.
          </p>
          <p className="text-xs">
            <span className="text-muted-foreground">{t('ws_settings.preview_label')} </span>
            <code className="font-mono text-foreground">{preview}</code>
          </p>
        </div>
        <div>
          <Button type="button" onClick={handleSave} disabled={saving || !dirty}>
            {saving ? t('ws_settings.saving') : t('action.save')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function WorkspaceStats() {
  const { t } = useTranslation();
  // Cheap "pagination off + read totalItems" trick — would scale ugly past
  // tens of thousands of rows but agency workspaces stay well below that.
  const { result: projects } = useList<Row<ProjectJsonld>>({
    resource: 'projects',
    pagination: { mode: 'off' },
  });
  const { result: tasks } = useList<Row<TaskJsonld>>({
    resource: 'tasks',
    pagination: { mode: 'off' },
  });

  const projectCount = projects?.data?.length ?? 0;
  const taskCount = tasks?.data?.length ?? 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('ws_settings.statistics')}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-3">
          <Stat label={t('ws_settings.stat_projects')} value={projectCount} />
          <Stat label={t('ws_settings.stat_tasks')} value={taskCount} />
        </dl>
      </CardContent>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
      <dt className="text-xs text-muted-foreground">{label}</dt>
    </div>
  );
}
