import { useTranslation } from 'react-i18next';
import { Loader2, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { intlLocale } from '@/lib/intl';
import { apiDetail, httpStatus, type TrashItem, useRestoreFromTrash, useTrash } from '@/lib/trash';

const ALL = '__all__';

/**
 * Papierkorb: everything deleted in this workspace, newest first, with who
 * deleted it — and one click to bring it back. Only holders of
 * `trash.restore` (owner/admin unless changed under "Rollen & Rechte") get
 * the list; everyone else sees why not.
 */
export function TrashPage() {
  const { t } = useTranslation();
  const trash = useTrash();
  const restore = useRestoreFromTrash();
  const [type, setType] = useState<string>(ALL);
  const [search, setSearch] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);

  const typeLabel = (key: string) => t(`trash.type.${key}`, { defaultValue: key });

  const types = useMemo(
    () =>
      Object.entries(trash.data?.counts ?? {}).sort(([a], [b]) => typeLabel(a).localeCompare(typeLabel(b), intlLocale())),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trash.data?.counts, t],
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return (trash.data?.items ?? []).filter(
      (item) =>
        (type === ALL || item.type === type) &&
        (needle === '' || item.label.toLocaleLowerCase().includes(needle) || (item.deletedBy?.name ?? '').toLocaleLowerCase().includes(needle)),
    );
  }, [trash.data?.items, type, search]);

  const onRestore = (item: TrashItem) => {
    setPendingId(item.id);
    restore.mutate(item, {
      onSuccess: () => {
        toast.success(t('trash.restored', { label: item.label || typeLabel(item.type) }));
      },
      onError: (error) => {
        toast.error(
          httpStatus(error) === 409 ? t('trash.restore_conflict') : t('trash.restore_failed'),
          { description: apiDetail(error) },
        );
      },
      onSettled: () => setPendingId(null),
    });
  };

  const dateFormat = new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Trash2 className="h-6 w-6" aria-hidden /> {t('trash.title')}
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">{t('trash.intro')}</p>
      </div>

      {trash.forbidden ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('trash.forbidden_title')}</CardTitle>
            <CardDescription>
              {t('trash.forbidden_text')}{' '}
              <Link to="/permissions" className="underline">
                {t('nav.role_permission_overrides')}
              </Link>
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Card>
          <CardHeader className="gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-56 flex-1">
                <Search className="text-muted-foreground absolute top-2.5 left-2.5 h-4 w-4" aria-hidden />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('trash.search')}
                  aria-label={t('trash.search')}
                  className="pl-8"
                />
              </div>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger className="w-64" aria-label={t('trash.filter_type')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>
                    {t('trash.all_types')} ({trash.data?.total ?? 0})
                  </SelectItem>
                  {types.map(([key, count]) => (
                    <SelectItem key={key} value={key}>
                      {typeLabel(key)} ({count})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {trash.data && trash.data.total > trash.data.items.length ? (
              <CardDescription>
                {t('trash.truncated', { shown: trash.data.items.length, total: trash.data.total })}
              </CardDescription>
            ) : null}
          </CardHeader>
          <CardContent>
            {trash.isLoading ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : trash.isError ? (
              <p className="text-destructive text-sm">{apiDetail(trash.error) ?? t('trash.load_failed')}</p>
            ) : rows.length === 0 ? (
              <p className="text-muted-foreground py-8 text-center text-sm">
                {(trash.data?.total ?? 0) === 0 ? t('trash.empty') : t('trash.no_match')}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('trash.col_type')}</TableHead>
                    <TableHead>{t('trash.col_label')}</TableHead>
                    <TableHead>{t('trash.col_deleted_at')}</TableHead>
                    <TableHead>{t('trash.col_deleted_by')}</TableHead>
                    <TableHead className="w-0">
                      <span className="sr-only">{t('trash.restore')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((item) => {
                    const busy = pendingId === item.id;
                    const label = item.label || t('trash.no_label');
                    return (
                      <TableRow key={`${item.type}:${item.id}`}>
                        <TableCell>
                          <Badge variant="secondary">{typeLabel(item.type)}</Badge>
                        </TableCell>
                        <TableCell className={item.label ? '' : 'text-muted-foreground italic'}>{label}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          {item.deletedAt ? dateFormat.format(new Date(item.deletedAt)) : '–'}
                        </TableCell>
                        <TableCell>{item.deletedBy?.name ?? '–'}</TableCell>
                        <TableCell>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pendingId !== null}
                            onClick={() => onRestore(item)}
                            aria-label={t('trash.restore_item', { label })}
                          >
                            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="h-4 w-4" aria-hidden />}
                            {t('trash.restore')}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
