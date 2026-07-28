import { type CrudFilter, useList, useTable } from '@refinedev/core';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { ProjectStarButton } from '@/components/ProjectStarButton';
import { TagPicker } from '@/components/TagPicker';
import { UserAvatarStack } from '@/components/UserAvatarStack';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';

import type { ProjectJsonld } from '@/api/types/project/Jsonld';
import type { ProjectMemberJsonld } from '@/api/types/projectMember/Jsonld';
import type { ProjectStatusJsonld } from '@/api/types/projectStatus/Jsonld';
import { api } from '@/lib/api';
import { useLiveResource } from '@/lib/mercure';
import type { Row } from '@/lib/refine';
import { useCustomerLookup } from '@/lib/useCustomerLookup';
import { LiveBadge } from '@/components/LiveBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function ProjectsListPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<'active' | 'all' | 'archived'>('active');
  const [tagFilter, setTagFilter] = useState<string[]>([]);

  const { tableQuery, setFilters, setCurrentPage } = useTable<Row<ProjectJsonld>>({
    resource: 'projects',
    sorters: { initial: [{ field: 'updatedAt', order: 'desc' }] },
    pagination: { currentPage: 1, pageSize: 50 },
    syncWithLocation: true,
  });
  const { connected: liveConnected } = useLiveResource('projects');

  const { result: statuses } = useList<Row<ProjectStatusJsonld>>({
    resource: 'project_statuses',
    pagination: { mode: 'off' },
  });
  const statusByIri = useMemo<Record<string, Row<ProjectStatusJsonld>>>(() => {
    const map: Record<string, Row<ProjectStatusJsonld>> = {};
    for (const s of statuses?.data ?? []) {
      if (s['@id']) map[s['@id']] = s;
    }
    return map;
  }, [statuses]);

  const { data: openTasksByProject } = useQuery({
    queryKey: ['open-task-counts'],
    queryFn: async () => {
      const { data } = await api.get<{ counts: Record<string, number> }>('/reports/open-task-counts');
      return data.counts;
    },
    staleTime: 60_000,
  });

  const { data: hoursPerProject } = useQuery({
    queryKey: ['projects-hours'],
    queryFn: async () => {
      const from = new Date();
      from.setFullYear(from.getFullYear() - 1);
      const to = new Date();
      to.setDate(to.getDate() + 1);
      const { data } = await api.get<{
        groups: { key: string; minutes: number }[];
      }>('/reports/time', {
        params: { from: from.toISOString(), to: to.toISOString(), groupBy: 'project' },
      });
      const map: Record<string, number> = {};
      for (const g of data.groups ?? []) {
        if (g.key) map[g.key] = g.minutes;
      }
      return map;
    },
    staleTime: 60_000,
  });

  const { result: projectMembers } = useList<Row<ProjectMemberJsonld>>({
    resource: 'project_members',
    pagination: { mode: 'off' },
  });

  const membersByProject = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const m of projectMembers?.data ?? []) {
      if (m.project && m.user) (map[m.project] ??= []).push(m.user);
    }
    return map;
  }, [projectMembers]);

  const applyFilters = (s: string, tags: string[]) => {
    const statusList = statuses?.data ?? [];
    const activeStatusIris = statusList.filter((st) => !st.isCompleted).map((st) => st['@id']);

    const filters: CrudFilter[] = [];

    if (scope === 'active') {
      if (activeStatusIris.length > 0) {
        filters.push({ field: 'status', operator: 'eq', value: activeStatusIris });
      }
      filters.push({ field: 'isArchived', operator: 'eq', value: false });
    } else if (scope === 'all') {
      filters.push({ field: 'isArchived', operator: 'eq', value: false });
    } else {
      filters.push({ field: 'isArchived', operator: 'eq', value: true });
    }

    if (s) filters.push({ field: 'name', operator: 'contains', value: s });
    if (tags.length > 0) {
      filters.push({ field: 'tags', operator: 'eq', value: tags.join(',') });
    }

    setFilters(filters, 'replace');
    setCurrentPage(1);
  };

  // Stable primitive key so this effect re-runs only when the scope or the set
  // of active-status IRIs actually changes — NOT on every render. The useList
  // `statuses` result changes identity each render, so depending on it directly
  // loops: effect → applyFilters → setFilters → re-render → new statuses ref →
  // effect … which froze the whole app.
  const activeStatusKey = useMemo(
    () => (statuses?.data ?? []).filter((st) => !st.isCompleted).map((st) => st['@id']).join(','),
    [statuses],
  );
  useEffect(() => {
    applyFilters(search, tagFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, activeStatusKey]);

  const rows = tableQuery.data?.data ?? [];
  const total = tableQuery.data?.total ?? 0;
  const isLoading = tableQuery.isLoading;
  const customerByIri = useCustomerLookup(rows.map((p) => p.customer));

  const groupedRows = useMemo(() => {
    const groups = new Map<string, Row<ProjectJsonld>[]>();

    for (const row of rows) {
      const key = row.status ?? '__none__';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(row);
    }

    return [...groups.entries()].sort((a, b) => {
      if (a[0] === '__none__') return 1;
      if (b[0] === '__none__') return -1;
      const posA = statusByIri[a[0]]?.position ?? 999;
      const posB = statusByIri[b[0]]?.position ?? 999;
      return posA - posB;
    });
  }, [rows, statusByIri]);

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const hasActiveFilter = search !== '' || tagFilter.length > 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-2xl">Projekte</h2>
            <LiveBadge connected={liveConnected} />
          </div>
          <p className="text-sm text-muted-foreground">
            {total}{' '}
            {scope === 'archived' ? 'archiviert' : scope === 'all' ? 'gesamt' : 'aktiv'}
          </p>
        </div>
        <Button onClick={() => navigate('/projects/create')}>
          <Plus className="size-4" /> Neues Projekt
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded bg-muted p-1 gap-0.5">
              {(['active', 'all', 'archived'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={scope === v}
                  onClick={() => {
                    setScope(v);
                  }}
                  className={`px-3 py-1 text-sm rounded transition ${
                    scope === v
                      ? 'bg-background shadow-sm font-medium'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {v === 'active' ? 'Aktiv' : v === 'all' ? 'Alle' : 'Archiviert'}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                placeholder="Projekt oder Kunde suchen …"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  applyFilters(e.target.value, tagFilter);
                }}
                className="pl-8"
              />
            </div>

            <TagPicker
              value={tagFilter}
              onChange={(next) => {
                setTagFilter(next);
                applyFilters(search, next);
              }}
              scope="project"
              disableCreate
              placeholder="Nach Tags filtern …"
            />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : rows.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground py-12">
              {hasActiveFilter
                ? 'Keine Treffer.'
                : scope === 'archived'
                  ? 'Keine archivierten Projekte.'
                  : scope === 'active'
                    ? 'Keine aktiven Projekte.'
                    : 'Keine Projekte.'}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Projekt</TableHead>
                  <TableHead className="w-36">Status</TableHead>
                  <TableHead className="w-40">Kunde</TableHead>
                  <TableHead className="w-24">Team</TableHead>
                  <TableHead className="w-48">Fortschritt</TableHead>
                  <TableHead className="w-36">Fällig</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groupedRows.map(([groupKey, groupProjects]) => {
                  const status = groupKey !== '__none__' ? statusByIri[groupKey] : null;

                  return (
                    <Fragment key={groupKey}>
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableCell colSpan={6} className="py-2">
                          <div className="flex items-center gap-2 text-sm">
                            {status ? (
                              <>
                                <span
                                  className="size-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: status.color }}
                                />
                                <span className="font-medium">{status.name}</span>
                              </>
                            ) : (
                              <>
                                <span className="size-2.5 rounded-full bg-border shrink-0" />
                                <span className="font-medium">Ohne Status</span>
                              </>
                            )}
                            <span className="text-muted-foreground">
                              · {groupProjects.length}{' '}
                              {groupProjects.length === 1 ? 'Projekt' : 'Projekte'}
                            </span>
                          </div>
                        </TableCell>
                      </TableRow>

                      {groupProjects.map((p) => {
                        const rowStatus = p.status ? statusByIri[p.status] : null;
                        const customer = p.customer ? customerByIri[p.customer] : null;
                        const spentMin = (p.id && hoursPerProject?.[p.id]) || 0;
                        const spentH = Math.round(spentMin / 60);
                        const budgetMin = p.budgetMinutes ?? 0;
                        const openTasks =
                          (p['@id'] && openTasksByProject?.[p['@id']]) || 0;

                        return (
                          <TableRow
                            key={p['@id']}
                            className="cursor-pointer"
                            onClick={() => p.id && navigate(`/projects/${p.id}`)}
                          >
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <span onClick={(e) => e.stopPropagation()}>
                                  <ProjectStarButton projectId={p.id} />
                                </span>
                                <div className="min-w-0">
                                  <div className="font-medium truncate">{p.name}</div>
                                  <div className="font-mono text-xs text-muted-foreground">
                                    {p.key}
                                    {(p as { number?: string | null }).number
                                      ? ` · ${(p as { number?: string | null }).number}`
                                      : ''}
                                  </div>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell>
                              {rowStatus ? (
                                <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs bg-muted">
                                  <span
                                    className="size-2 rounded-full shrink-0"
                                    style={{ backgroundColor: rowStatus.color }}
                                  />
                                  {rowStatus.name}
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {customer ? (
                                <span>{customer.name}</span>
                              ) : (
                                <span className="text-muted-foreground">Intern</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <UserAvatarStack
                                iris={(p['@id'] ? membersByProject[p['@id']] : null) ?? []}
                                size="sm"
                                max={3}
                              />
                            </TableCell>
                            <TableCell>
                              {budgetMin > 0 ? (
                                (() => {
                                  const pct = Math.min(
                                    100,
                                    (spentMin / budgetMin) * 100,
                                  );
                                  const barColor =
                                    spentMin > budgetMin
                                      ? 'bg-destructive'
                                      : pct >= 90
                                        ? 'bg-emerald-500'
                                        : 'bg-primary';

                                  return (
                                    <div className="space-y-1">
                                      <div className="h-1.5 rounded bg-muted w-full">
                                        <div
                                          className={`h-1.5 rounded ${barColor}`}
                                          style={{ width: `${pct}%` }}
                                        />
                                      </div>
                                      <div className="text-xs tabular-nums text-muted-foreground">
                                        {spentH} / {Math.round(budgetMin / 60)} h
                                      </div>
                                    </div>
                                  );
                                })()
                              ) : (
                                <div className="text-xs text-muted-foreground">
                                  <span>{spentH} h</span>
                                  {openTasks > 0 && (
                                    <span> · {openTasks} offen</span>
                                  )}
                                </div>
                              )}
                            </TableCell>
                            <TableCell>
                              {p.dueOn ? (
                                (() => {
                                  const due = new Date(p.dueOn);
                                  const days = Math.ceil(
                                    (due.getTime() - today.getTime()) /
                                      (1000 * 60 * 60 * 24),
                                  );

                                  let relativeClass = 'text-muted-foreground';
                                  let relativeText: string;

                                  if (days < 0) {
                                    relativeClass = 'text-destructive';
                                    const abs = Math.abs(days);
                                    relativeText = `${abs} ${abs === 1 ? 'Tag' : 'Tage'} überfällig`;
                                  } else if (days === 0) {
                                    relativeClass =
                                      'text-amber-600 dark:text-amber-400';
                                    relativeText = 'heute';
                                  } else if (days === 1) {
                                    relativeClass =
                                      'text-amber-600 dark:text-amber-400';
                                    relativeText = 'morgen';
                                  } else if (days <= 7) {
                                    relativeClass =
                                      'text-amber-600 dark:text-amber-400';
                                    relativeText = `in ${days} Tagen`;
                                  } else {
                                    relativeText = `in ${days} Tagen`;
                                  }

                                  return (
                                    <div className="text-right text-xs">
                                      <div className="font-semibold">
                                        {due.toLocaleDateString()}
                                      </div>
                                      <div className={relativeClass}>
                                        {relativeText}
                                      </div>
                                    </div>
                                  );
                                })()
                              ) : (
                                <span className="text-muted-foreground text-xs">
                                  —
                                </span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
