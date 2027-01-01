import { useTranslation } from 'react-i18next';
import { Archive, ArchiveRestore, Check, GitMerge, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { apiErrorText } from '@/lib/erpSettings';
import {
  type ProductAttributeJsonld,
  type ProductAttributeOptionJsonld,
  statusOf,
  useAttributeOptions,
  violationsByField,
} from '@/lib/productAttributes';
import type { Row } from '@/lib/refine';

const MERGE_PATCH = { headers: { 'Content-Type': 'application/merge-patch+json' } };
const SWATCH_RE = /^#[0-9A-Fa-f]{6}$/;

type Draft = { name: string; nameEn: string; swatch: string };
const emptyDraft: Draft = { name: '', nameEn: '', swatch: '' };

/**
 * Options of one select attribute. A used option cannot be deleted: the
 * dialog offers to merge it into another option (values move along) or to
 * archive it.
 */
export function AttributeOptionsDialog({
  attribute,
  canEdit,
  onClose,
}: {
  attribute: Row<ProductAttributeJsonld>;
  canEdit: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { rows, refresh } = useAttributeOptions();
  const options = rows.filter((o) => o.attribute === attribute['@id']).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [edit, setEdit] = useState<Draft>(emptyDraft);
  const [merging, setMerging] = useState<Row<ProductAttributeOptionJsonld> | null>(null);
  // A used option the user tried to delete: the way out is offered in the dialog,
  // not in a toast — the modal blocks clicks outside and toasts time out.
  const [inUse, setInUse] = useState<Row<ProductAttributeOptionJsonld> | null>(null);
  const [busy, setBusy] = useState(false);
  const reason = canEdit ? undefined : t('product_attributes.admin_only');

  const payload = (d: Draft) => ({
    name: d.name.trim(),
    nameTranslations: d.nameEn.trim() ? { en: d.nameEn.trim() } : {},
    swatch: d.swatch.trim() || null,
  });
  const draftError = (d: Draft) =>
    d.name.trim() === '' ? t('product_attributes.error_name') : d.swatch.trim() !== '' && !SWATCH_RE.test(d.swatch.trim()) ? t('product_attributes.error_swatch') : null;

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      refresh();
      return true;
    } catch (err) {
      const fields = violationsByField(err);
      toast.error(fields ? Object.values(fields).join(' ') : apiErrorText(err) ?? t('toast.could_not_save'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const ok = await run(
      () => api.post('/product_attribute_options', { ...payload(draft), attribute: attribute['@id'], position: options.length }),
      t('product_attributes.option_added', { name: draft.name.trim() }),
    );
    if (ok) setDraft(emptyDraft);
  };

  const saveEdit = async (id: string) => {
    const ok = await run(() => api.patch(`/product_attribute_options/${id}`, payload(edit), MERGE_PATCH), t('product_attributes.saved'));
    if (ok) setEditingId(null);
  };

  const remove = async (option: Row<ProductAttributeOptionJsonld>) => {
    setBusy(true);
    try {
      await api.delete(`/product_attribute_options/${option.id}`);
      toast.success(t('product_attributes.option_deleted', { name: option.name }));
      refresh();
    } catch (err) {
      if (statusOf(err) === 409) {
        setInUse(option);
      } else {
        toast.error(apiErrorText(err) ?? t('toast.could_not_save'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('product_attributes.options_for', { name: attribute.name })}</DialogTitle>
          <DialogDescription>{t('product_attributes.options_hint')}</DialogDescription>
        </DialogHeader>

        {inUse ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <p className="min-w-0 flex-1">{t('product_attributes.option_in_use', { name: inUse.name })}</p>
            <Button
              size="sm"
              variant="outline"
              disabled={options.length < 2}
              title={options.length < 2 ? t('product_attributes.merge_needs_two') : undefined}
              onClick={() => {
                setMerging(inUse);
                setInUse(null);
              }}
            >
              <GitMerge className="size-4" />
              {t('product_attributes.merge')}
            </Button>
            {!inUse.isArchived ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const option = inUse;
                  setInUse(null);
                  void run(
                    () => api.patch(`/product_attribute_options/${option.id}`, { isArchived: true }, MERGE_PATCH),
                    t('product_attributes.archived', { name: option.name }),
                  );
                }}
              >
                <Archive className="size-4" />
                {t('product_attributes.archive')}
              </Button>
            ) : null}
            <Button variant="ghost" size="icon" className="size-8" title={t('action.close')} aria-label={t('action.close')} onClick={() => setInUse(null)}>
              <X className="size-4" />
            </Button>
          </div>
        ) : null}

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12" />
              <TableHead>{t('product_attributes.field_name')}</TableHead>
              <TableHead>{t('product_attributes.field_name_en')}</TableHead>
              <TableHead className="w-44" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {options.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-6 text-center text-sm text-muted-foreground">
                  {t('product_attributes.options_empty')}
                </TableCell>
              </TableRow>
            ) : null}
            {options.map((o) =>
              editingId === o.id ? (
                <TableRow key={o.id}>
                  <TableCell>
                    <SwatchInput value={edit.swatch} onChange={(swatch) => setEdit({ ...edit, swatch })} />
                  </TableCell>
                  <TableCell>
                    <Input value={edit.name} aria-label={t('product_attributes.field_name')} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                  </TableCell>
                  <TableCell>
                    <Input value={edit.nameEn} aria-label={t('product_attributes.field_name_en')} onChange={(e) => setEdit({ ...edit, nameEn: e.target.value })} />
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={busy || draftError(edit) !== null}
                        title={draftError(edit) ?? t('action.save')}
                        aria-label={t('action.save')}
                        onClick={() => void saveEdit(o.id!)}
                      >
                        <Check className="size-4" />
                      </Button>
                      <Button variant="ghost" size="icon" title={t('action.cancel')} aria-label={t('action.cancel')} onClick={() => setEditingId(null)}>
                        <X className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                <TableRow key={o.id} className={o.isArchived ? 'text-muted-foreground' : undefined}>
                  <TableCell>
                    {o.swatch ? <span className="block size-5 rounded border" style={{ backgroundColor: o.swatch }} title={o.swatch} /> : null}
                  </TableCell>
                  <TableCell>
                    {o.name}
                    {o.isArchived ? <span className="ml-2 text-xs">({t('product_attributes.flag_archived')})</span> : null}
                  </TableCell>
                  <TableCell>{o.nameTranslations?.en ?? ''}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={!canEdit || busy}
                        title={reason ?? t('action.edit')}
                        aria-label={t('product_attributes.edit_named', { name: o.name })}
                        onClick={() => {
                          setEditingId(o.id!);
                          setEdit({ name: o.name, nameEn: o.nameTranslations?.en ?? '', swatch: o.swatch ?? '' });
                        }}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={!canEdit || busy || options.length < 2}
                        title={reason ?? (options.length < 2 ? t('product_attributes.merge_needs_two') : t('product_attributes.merge'))}
                        aria-label={t('product_attributes.merge_named', { name: o.name })}
                        onClick={() => setMerging(o)}
                      >
                        <GitMerge className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={!canEdit || busy}
                        title={reason ?? t(o.isArchived ? 'product_attributes.restore' : 'product_attributes.archive')}
                        aria-label={t(o.isArchived ? 'product_attributes.restore_named' : 'product_attributes.archive_named', { name: o.name })}
                        onClick={() =>
                          void run(
                            () => api.patch(`/product_attribute_options/${o.id}`, { isArchived: !o.isArchived }, MERGE_PATCH),
                            t(o.isArchived ? 'product_attributes.restored' : 'product_attributes.archived', { name: o.name }),
                          )
                        }
                      >
                        {o.isArchived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={!canEdit || busy}
                        title={reason ?? t('product_attributes.delete')}
                        aria-label={t('product_attributes.delete_named', { name: o.name })}
                        onClick={() => void remove(o)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ),
            )}
          </TableBody>
        </Table>

        {canEdit ? (
          <div className="grid grid-cols-[auto_1fr_1fr_auto] items-end gap-2 border-t pt-4">
            <div className="space-y-1.5">
              <Label>{t('product_attributes.field_swatch')}</Label>
              <SwatchInput value={draft.swatch} onChange={(swatch) => setDraft({ ...draft, swatch })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="opt-name">{t('product_attributes.new_option')}</Label>
              <Input
                id="opt-name"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && draftError(draft) === null && void add()}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="opt-name-en">{t('product_attributes.field_name_en')}</Label>
              <Input id="opt-name-en" value={draft.nameEn} onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })} />
            </div>
            <Button onClick={() => void add()} disabled={busy || draftError(draft) !== null} title={draftError(draft) ?? undefined}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              {t('product_attributes.add_option')}
            </Button>
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
      {merging ? (
        <MergeDialog
          from={merging}
          candidates={options.filter((o) => o.id !== merging.id)}
          onClose={() => setMerging(null)}
          onMerged={() => {
            setMerging(null);
            refresh();
          }}
        />
      ) : null}
    </Dialog>
  );
}

/** Colour swatch: native picker plus "none". */
function SwatchInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-1">
      <input
        type="color"
        className="h-9 w-9 cursor-pointer rounded border bg-transparent p-0.5"
        value={SWATCH_RE.test(value) ? value : '#ffffff'}
        aria-label={t('product_attributes.field_swatch')}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
      />
      {value ? (
        <Button variant="ghost" size="icon" className="size-7" title={t('product_attributes.swatch_none')} aria-label={t('product_attributes.swatch_none')} onClick={() => onChange('')}>
          <X className="size-3" />
        </Button>
      ) : null}
    </div>
  );
}

function MergeDialog({
  from,
  candidates,
  onClose,
  onMerged,
}: {
  from: Row<ProductAttributeOptionJsonld>;
  candidates: Row<ProductAttributeOptionJsonld>[];
  onClose: () => void;
  onMerged: () => void;
}) {
  const { t } = useTranslation();
  const [into, setInto] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const target = candidates.find((c) => c['@id'] === into);

  const merge = async () => {
    setBusy(true);
    try {
      const { data } = await api.post<{ products: number }>(`/product_attribute_options/${from.id}/merge`, { into });
      toast.success(t('product_attributes.merged', { from: from.name, into: target?.name ?? '', count: data.products }));
      onMerged();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('toast.could_not_save'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('product_attributes.merge_title', { name: from.name })}</DialogTitle>
          <DialogDescription>{t('product_attributes.merge_text', { name: from.name })}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="merge-into">{t('product_attributes.merge_into')}</Label>
          <Select value={into} onValueChange={setInto}>
            <SelectTrigger id="merge-into">
              <SelectValue placeholder={t('product_attributes.merge_choose')} />
            </SelectTrigger>
            <SelectContent>
              {candidates.map((c) => (
                <SelectItem key={c.id} value={c['@id']}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={() => void merge()} disabled={busy || !target} title={target ? undefined : t('product_attributes.merge_choose')}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <GitMerge className="size-4" />}
            {t('product_attributes.merge')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
