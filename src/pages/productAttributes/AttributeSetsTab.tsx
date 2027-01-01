import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, Check, Layers, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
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
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import { apiErrorText } from '@/lib/erpSettings';
import {
  type ProductAttributeGroupItemJsonld,
  type ProductAttributeGroupJsonld,
  type ProductAttributeJsonld,
  useAttributeGroupItems,
  useAttributeGroups,
  useAttributeSets,
  useProductAttributes,
  violationsByField,
} from '@/lib/productAttributes';
import type { Row } from '@/lib/refine';

const MERGE_PATCH = { headers: { 'Content-Type': 'application/merge-patch+json' } };
const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

type Confirm = { title: string; text: string; run: () => Promise<unknown>; done: string };

/**
 * Attribute sets → groups (tabs of the product form) → attributes in order.
 * Taking an attribute out of a set or deleting a group never touches values
 * on products — they belong to product × attribute, not to the set.
 */
export function AttributeSetsTab({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation();
  const sets = useAttributeSets();
  const groups = useAttributeGroups();
  const items = useAttributeGroupItems();
  const attributes = useProductAttributes();
  const [chosen, setSelected] = useState<string>('');
  const [newSet, setNewSet] = useState('');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);
  const reason = canEdit ? undefined : t('product_attributes.admin_only');

  const sortedSets = [...sets.rows].sort(byPosition);
  // The chosen set, or the first one when nothing (or a deleted set) is chosen.
  const selected = sortedSets.some((s) => s['@id'] === chosen) ? chosen : (sortedSets[0]?.['@id'] ?? '');

  const set = sortedSets.find((s) => s['@id'] === selected) ?? null;
  const setGroups = groups.rows.filter((g) => g.attributeSet === selected).sort(byPosition);
  const setItems = items.rows.filter((i) => i.attributeSet === selected);
  const attributeByIri = useMemo(() => new Map(attributes.rows.map((a) => [a['@id'], a])), [attributes.rows]);
  const placed = new Set(setItems.map((i) => i.attribute));
  const unplaced = attributes.rows.filter((a) => !a.isArchived && !placed.has(a['@id'])).sort(byPosition);

  const refreshAll = () => {
    sets.refresh();
    groups.refresh();
    items.refresh();
  };

  const run = async (action: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    try {
      await action();
      if (success) toast.success(success);
      refreshAll();
      return true;
    } catch (err) {
      const fields = violationsByField(err);
      toast.error(fields ? Object.values(fields).join(' ') : apiErrorText(err) ?? t('toast.could_not_save'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addSet = async () => {
    const name = newSet.trim();
    let created: string | null = null;
    const ok = await run(async () => {
      const { data } = await api.post<{ '@id': string }>('/product_attribute_sets', {
        name,
        position: sortedSets.length,
        workspace: `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}`,
      });
      created = data['@id'];
    }, t('product_attributes.set_added', { name }));
    if (ok) {
      setNewSet('');
      if (created) setSelected(created);
    }
  };

  if (sets.isLoading) return <Skeleton className="h-40 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {sortedSets.length > 0 ? (
          <div className="min-w-56 space-y-1.5">
            <Label htmlFor="set-select">{t('product_attributes.set')}</Label>
            <Select value={selected} onValueChange={setSelected}>
              <SelectTrigger id="set-select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sortedSets.map((s) => (
                  <SelectItem key={s.id} value={s['@id']}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {canEdit ? (
          <div className="flex items-end gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="set-new">{t('product_attributes.new_set')}</Label>
              <Input id="set-new" value={newSet} onChange={(e) => setNewSet(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && newSet.trim() && void addSet()} />
            </div>
            <Button variant="outline" disabled={busy || !newSet.trim()} title={newSet.trim() ? undefined : t('product_attributes.error_name')} onClick={() => void addSet()}>
              <Plus className="size-4" />
              {t('product_attributes.add_set')}
            </Button>
          </div>
        ) : null}
      </div>

      {set === null ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">{t('product_attributes.sets_empty')}</CardContent>
        </Card>
      ) : (
        <>
          <SetHeader
            key={set.id}
            name={set.name}
            canEdit={canEdit}
            busy={busy}
            onRename={(name) => run(() => api.patch(`/product_attribute_sets/${set.id}`, { name }, MERGE_PATCH), t('product_attributes.saved'))}
            onDelete={() =>
              setConfirm({
                title: t('product_attributes.delete_set_title', { name: set.name }),
                text: t('product_attributes.delete_set_text'),
                run: () => api.delete(`/product_attribute_sets/${set.id}`),
                done: t('product_attributes.set_deleted', { name: set.name }),
              })
            }
          />
          {setGroups.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('product_attributes.groups_empty')}</p>
          ) : null}
          <div className="grid gap-4 lg:grid-cols-2">
            {setGroups.map((g, gi) => (
              <GroupCard
                key={g.id}
                group={g}
                groups={setGroups}
                items={setItems.filter((i) => i.group === g['@id']).sort(byPosition)}
                attributeByIri={attributeByIri}
                unplaced={unplaced}
                canEdit={canEdit}
                busy={busy}
                isFirst={gi === 0}
                isLast={gi === setGroups.length - 1}
                run={run}
                onDelete={() =>
                  setConfirm({
                    title: t('product_attributes.delete_group_title', { name: g.name }),
                    text: t('product_attributes.delete_group_text'),
                    run: () => api.delete(`/product_attribute_groups/${g.id}`),
                    done: t('product_attributes.group_deleted', { name: g.name }),
                  })
                }
                onMoveGroup={(dir) => {
                  const other = setGroups[gi + dir];
                  void run(() =>
                    Promise.all([
                      api.patch(`/product_attribute_groups/${g.id}`, { position: other.position }, MERGE_PATCH),
                      api.patch(`/product_attribute_groups/${other.id}`, { position: g.position }, MERGE_PATCH),
                    ]),
                  );
                }}
              />
            ))}
          </div>
          {canEdit ? (
            <AddGroup
              busy={busy}
              onAdd={(name) =>
                run(
                  () => api.post('/product_attribute_groups', { attributeSet: set['@id'], name, position: setGroups.length === 0 ? 0 : Math.max(...setGroups.map((g) => g.position)) + 1 }),
                  t('product_attributes.group_added', { name }),
                )
              }
            />
          ) : (
            <p className="text-xs text-muted-foreground">{reason}</p>
          )}
        </>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirm) void run(confirm.run, confirm.done);
                setConfirm(null);
              }}
            >
              {t('product_attributes.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function SetHeader({
  name,
  canEdit,
  busy,
  onRename,
  onDelete,
}: {
  name: string;
  canEdit: boolean;
  busy: boolean;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const reason = canEdit ? undefined : t('product_attributes.admin_only');

  return (
    <div className="flex items-center gap-2">
      <Layers className="size-5 text-muted-foreground" />
      {editing ? (
        <>
          <Input className="max-w-xs" value={value} aria-label={t('product_attributes.field_name')} onChange={(e) => setValue(e.target.value)} />
          <Button
            variant="ghost"
            size="icon"
            disabled={busy || !value.trim()}
            title={t('action.save')}
            aria-label={t('action.save')}
            onClick={async () => {
              if (await onRename(value.trim())) setEditing(false);
            }}
          >
            <Check className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" title={t('action.cancel')} aria-label={t('action.cancel')} onClick={() => setEditing(false)}>
            <X className="size-4" />
          </Button>
        </>
      ) : (
        <>
          <h3 className="text-lg font-medium">{name}</h3>
          <Button variant="ghost" size="icon" disabled={!canEdit} title={reason ?? t('product_attributes.rename')} aria-label={t('product_attributes.rename_named', { name })} onClick={() => setEditing(true)}>
            <Pencil className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" disabled={!canEdit || busy} title={reason ?? t('product_attributes.delete_set')} aria-label={t('product_attributes.delete_named', { name })} onClick={onDelete}>
            <Trash2 className="size-4" />
          </Button>
        </>
      )}
    </div>
  );
}

function GroupCard({
  group,
  groups,
  items,
  attributeByIri,
  unplaced,
  canEdit,
  busy,
  isFirst,
  isLast,
  run,
  onDelete,
  onMoveGroup,
}: {
  group: Row<ProductAttributeGroupJsonld>;
  groups: Row<ProductAttributeGroupJsonld>[];
  items: Row<ProductAttributeGroupItemJsonld>[];
  attributeByIri: Map<string, Row<ProductAttributeJsonld>>;
  unplaced: Row<ProductAttributeJsonld>[];
  canEdit: boolean;
  busy: boolean;
  isFirst: boolean;
  isLast: boolean;
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>;
  onDelete: () => void;
  onMoveGroup: (dir: -1 | 1) => void;
}) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(group.name);
  const reason = canEdit ? undefined : t('product_attributes.admin_only');

  const swap = (index: number, dir: -1 | 1) => {
    const a = items[index];
    const b = items[index + dir];
    // Positions may be equal (both 0) for items added in one go: renumber.
    const posA = index + dir;
    const posB = index;
    void run(() =>
      Promise.all([
        api.patch(`/product_attribute_group_items/${a.id}`, { position: posA }, MERGE_PATCH),
        api.patch(`/product_attribute_group_items/${b.id}`, { position: posB }, MERGE_PATCH),
      ]),
    );
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
        {renaming ? (
          <div className="flex items-center gap-1">
            <Input className="h-8" value={name} aria-label={t('product_attributes.field_name')} onChange={(e) => setName(e.target.value)} />
            <Button
              variant="ghost"
              size="icon"
              disabled={busy || !name.trim()}
              title={t('action.save')}
              aria-label={t('action.save')}
              onClick={async () => {
                if (await run(() => api.patch(`/product_attribute_groups/${group.id}`, { name: name.trim() }, MERGE_PATCH))) setRenaming(false);
              }}
            >
              <Check className="size-4" />
            </Button>
            <Button variant="ghost" size="icon" title={t('action.cancel')} aria-label={t('action.cancel')} onClick={() => setRenaming(false)}>
              <X className="size-4" />
            </Button>
          </div>
        ) : (
          <CardTitle className="text-base">{group.name}</CardTitle>
        )}
        <div className="flex gap-1">
          <Button variant="ghost" size="icon" disabled={!canEdit || busy || isFirst} title={reason ?? t('product_attributes.move_up')} aria-label={t('product_attributes.move_up_named', { name: group.name })} onClick={() => onMoveGroup(-1)}>
            <ArrowUp className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" disabled={!canEdit || busy || isLast} title={reason ?? t('product_attributes.move_down')} aria-label={t('product_attributes.move_down_named', { name: group.name })} onClick={() => onMoveGroup(1)}>
            <ArrowDown className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" disabled={!canEdit} title={reason ?? t('product_attributes.rename')} aria-label={t('product_attributes.rename_named', { name: group.name })} onClick={() => setRenaming(true)}>
            <Pencil className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" disabled={!canEdit || busy} title={reason ?? t('product_attributes.delete_group')} aria-label={t('product_attributes.delete_named', { name: group.name })} onClick={onDelete}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {items.length === 0 ? <p className="text-sm text-muted-foreground">{t('product_attributes.group_no_attributes')}</p> : null}
        <ul className="divide-y">
          {items.map((item, index) => {
            const attr = attributeByIri.get(item.attribute);
            const label = attr?.name ?? '—';
            return (
              <li key={item.id} className="flex items-center gap-2 py-1.5">
                <div className="min-w-0 flex-1">
                  <div className={attr?.isArchived ? 'text-muted-foreground' : undefined}>
                    {label}
                    {attr?.isArchived ? <span className="ml-1 text-xs">({t('product_attributes.flag_archived')})</span> : null}
                  </div>
                  <div className="font-mono text-xs text-muted-foreground">{attr?.code}</div>
                </div>
                {groups.length > 1 && canEdit ? (
                  <Select
                    value={item.group}
                    disabled={busy}
                    onValueChange={(to) => void run(() => api.patch(`/product_attribute_group_items/${item.id}`, { group: to, position: 999 }, MERGE_PATCH))}
                  >
                    <SelectTrigger className="h-8 w-36" aria-label={t('product_attributes.move_to_group', { name: label })}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {groups.map((g) => (
                        <SelectItem key={g.id} value={g['@id']}>
                          {g.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}
                <Button variant="ghost" size="icon" className="size-8" disabled={!canEdit || busy || index === 0} title={reason ?? t('product_attributes.move_up')} aria-label={t('product_attributes.move_up_named', { name: label })} onClick={() => swap(index, -1)}>
                  <ArrowUp className="size-4" />
                </Button>
                <Button variant="ghost" size="icon" className="size-8" disabled={!canEdit || busy || index === items.length - 1} title={reason ?? t('product_attributes.move_down')} aria-label={t('product_attributes.move_down_named', { name: label })} onClick={() => swap(index, 1)}>
                  <ArrowDown className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  disabled={!canEdit || busy}
                  title={reason ?? t('product_attributes.remove_from_set')}
                  aria-label={t('product_attributes.remove_from_set_named', { name: label })}
                  onClick={() => void run(() => api.delete(`/product_attribute_group_items/${item.id}`), t('product_attributes.removed_from_set', { name: label }))}
                >
                  <X className="size-4" />
                </Button>
              </li>
            );
          })}
        </ul>
        {canEdit ? (
          <Select
            value=""
            disabled={busy || unplaced.length === 0}
            onValueChange={(attribute) =>
              void run(() =>
                api.post('/product_attribute_group_items', { group: group['@id'], attribute, position: items.length }),
              )
            }
          >
            <SelectTrigger className="h-8" aria-label={t('product_attributes.add_attribute_to', { name: group.name })} title={unplaced.length === 0 ? t('product_attributes.all_placed') : undefined}>
              <SelectValue placeholder={unplaced.length === 0 ? t('product_attributes.all_placed') : t('product_attributes.add_attribute')} />
            </SelectTrigger>
            <SelectContent>
              {unplaced.map((a) => (
                <SelectItem key={a.id} value={a['@id']}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </CardContent>
    </Card>
  );
}

function AddGroup({ busy, onAdd }: { busy: boolean; onAdd: (name: string) => Promise<boolean> }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const submit = async () => {
    if (await onAdd(name.trim())) setName('');
  };
  return (
    <div className="flex items-end gap-2">
      <div className="space-y-1.5">
        <Label htmlFor="group-new">{t('product_attributes.new_group')}</Label>
        <Input id="group-new" value={name} placeholder={t('product_attributes.group_placeholder')} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && void submit()} />
      </div>
      <Button variant="outline" disabled={busy || !name.trim()} title={name.trim() ? undefined : t('product_attributes.error_name')} onClick={() => void submit()}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        {t('product_attributes.add_group')}
      </Button>
    </div>
  );
}
