import { useTranslation } from 'react-i18next';
import { Archive, ArchiveRestore, ListChecks, Loader2, Pencil, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useWorkspaceRole } from '@/hooks/useWorkspaceRole';
import { api } from '@/lib/api';
import { apiErrorText } from '@/lib/erpSettings';
import {
  hasOptions,
  type ProductAttributeJsonld,
  statusOf,
  useAttributeOptions,
  useProductAttributes,
} from '@/lib/productAttributes';
import type { Row } from '@/lib/refine';
import { AttributeDialog } from './AttributeDialog';
import { AttributeOptionsDialog } from './AttributeOptionsDialog';
import { AttributeSetsTab } from './AttributeSetsTab';

const MERGE_PATCH = { headers: { 'Content-Type': 'application/merge-patch+json' } };

/**
 * Attribute schema of the catalogue (erp-plan 2.7): attributes with their
 * options, and attribute sets. Editing is reserved for owner/admin by
 * default (capability catalog.manage_attributes); members see the schema.
 */
export function ProductAttributesPage() {
  const { t } = useTranslation();
  const { isAdmin } = useWorkspaceRole();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl">
          <SlidersHorizontal className="size-6 text-muted-foreground" />
          {t('product_attributes.heading')}
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">{t('product_attributes.intro')}</p>
      </div>
      <Tabs defaultValue="attributes">
        <TabsList>
          <TabsTrigger value="attributes">{t('product_attributes.tab_attributes')}</TabsTrigger>
          <TabsTrigger value="sets">{t('product_attributes.tab_sets')}</TabsTrigger>
        </TabsList>
        <TabsContent value="attributes" className="pt-4">
          <AttributesTab canEdit={isAdmin} />
        </TabsContent>
        <TabsContent value="sets" className="pt-4">
          <AttributeSetsTab canEdit={isAdmin} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function AttributesTab({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation();
  const { rows, isLoading, refresh } = useProductAttributes();
  const { rows: options } = useAttributeOptions();
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Row<ProductAttributeJsonld> | 'new' | null>(null);
  const [optionsFor, setOptionsFor] = useState<Row<ProductAttributeJsonld> | null>(null);
  const [deleting, setDeleting] = useState<Row<ProductAttributeJsonld> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const reason = canEdit ? undefined : t('product_attributes.admin_only');

  const optionCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of options) {
      if (!o.isArchived) counts.set(o.attribute, (counts.get(o.attribute) ?? 0) + 1);
    }
    return counts;
  }, [options]);

  const archivedCount = rows.filter((r) => r.isArchived).length;
  const visible = rows.filter((r) => showArchived || !r.isArchived);

  const setArchived = async (row: Row<ProductAttributeJsonld>, isArchived: boolean) => {
    setBusy(row.id ?? null);
    try {
      await api.patch(`/product_attributes/${row.id}`, { isArchived }, MERGE_PATCH);
      toast.success(t(isArchived ? 'product_attributes.archived' : 'product_attributes.restored', { name: row.name }));
      refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('toast.could_not_save'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (row: Row<ProductAttributeJsonld>) => {
    setDeleting(null);
    setBusy(row.id ?? null);
    try {
      await api.delete(`/product_attributes/${row.id}`);
      toast.success(t('product_attributes.deleted', { name: row.name }));
      refresh();
    } catch (err) {
      if (statusOf(err) === 409) {
        // Values exist: offer what the API suggests instead of its English text.
        toast.error(t('product_attributes.delete_has_values', { name: row.name }), {
          action: { label: t('product_attributes.archive'), onClick: () => void setArchived(row, true) },
        });
      } else {
        toast.error(apiErrorText(err) ?? t('toast.could_not_save'));
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {archivedCount > 0 ? (
            <div className="flex items-center gap-2">
              <Switch id="show-archived" checked={showArchived} onCheckedChange={setShowArchived} />
              <Label htmlFor="show-archived" className="text-sm font-normal">
                {t('product_attributes.show_archived', { count: archivedCount })}
              </Label>
            </div>
          ) : (
            <span />
          )}
          <Button size="sm" disabled={!canEdit} title={reason} onClick={() => setEditing('new')}>
            <Plus className="size-4" />
            {t('product_attributes.add')}
          </Button>
        </div>

        {isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : visible.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('product_attributes.empty')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('product_attributes.col_name')}</TableHead>
                <TableHead className="w-40">{t('product_attributes.col_type')}</TableHead>
                <TableHead>{t('product_attributes.col_flags')}</TableHead>
                <TableHead className="w-44" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((r) => (
                <TableRow key={r.id} className={r.isArchived ? 'text-muted-foreground' : undefined}>
                  <TableCell>
                    <div className="font-medium">
                      {r.name}
                      {r.unit ? <span className="font-normal text-muted-foreground"> ({r.unit})</span> : null}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">{r.code}</div>
                  </TableCell>
                  <TableCell>
                    {t(`product_attributes.type_${r.inputType}`)}
                    {hasOptions(r.inputType) ? (
                      <div className="text-xs text-muted-foreground">
                        {t('product_attributes.option_count', { count: optionCount.get(r['@id']) ?? 0 })}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <FlagBadges attribute={r} />
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {hasOptions(r.inputType) ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          title={t('product_attributes.options')}
                          aria-label={t('product_attributes.options_for', { name: r.name })}
                          onClick={() => setOptionsFor(r)}
                        >
                          <ListChecks className="size-4" />
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={!canEdit}
                        title={reason ?? t('action.edit')}
                        aria-label={t('product_attributes.edit_named', { name: r.name })}
                        onClick={() => setEditing(r)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={!canEdit || busy !== null}
                        title={reason ?? t(r.isArchived ? 'product_attributes.restore' : 'product_attributes.archive')}
                        aria-label={t(r.isArchived ? 'product_attributes.restore_named' : 'product_attributes.archive_named', {
                          name: r.name,
                        })}
                        onClick={() => void setArchived(r, !r.isArchived)}
                      >
                        {busy === r.id ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : r.isArchived ? (
                          <ArchiveRestore className="size-4" />
                        ) : (
                          <Archive className="size-4" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={!canEdit || busy !== null}
                        title={reason ?? t('product_attributes.delete')}
                        aria-label={t('product_attributes.delete_named', { name: r.name })}
                        onClick={() => setDeleting(r)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {editing ? (
        <AttributeDialog
          attribute={editing === 'new' ? null : editing}
          nextPosition={rows.length}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      ) : null}
      {optionsFor ? (
        <AttributeOptionsDialog attribute={optionsFor} canEdit={canEdit} onClose={() => setOptionsFor(null)} />
      ) : null}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('product_attributes.delete_title', { name: deleting?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('product_attributes.delete_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleting && void remove(deleting)}>
              {t('product_attributes.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

/** The switched-on flags as short badges; nothing when none is on. */
function FlagBadges({ attribute }: { attribute: ProductAttributeJsonld }) {
  const { t } = useTranslation();
  const flags = (
    [
      ['isArchived', 'flag_archived'],
      ['isRequired', 'flag_required'],
      ['isVariantAxis', 'flag_variant_axis'],
      ['isFilterable', 'flag_filterable'],
      ['isSearchable', 'flag_searchable'],
      ['isSortable', 'flag_sortable'],
      ['isComparable', 'flag_comparable'],
      ['isChannelScoped', 'flag_channel_scoped'],
      ['isTranslatable', 'flag_translatable'],
    ] as const
  ).filter(([key]) => attribute[key]);

  return (
    <div className="flex flex-wrap gap-1">
      {flags.map(([key, label]) => (
        <Badge key={key} variant={key === 'isArchived' ? 'outline' : 'secondary'} className="font-normal">
          {t(`product_attributes.${label}`)}
        </Badge>
      ))}
    </div>
  );
}
