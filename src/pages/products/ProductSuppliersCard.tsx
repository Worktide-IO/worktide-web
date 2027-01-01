import { useTranslation } from 'react-i18next';
import { Loader2, Pencil, Plus, Star, Trash2, Truck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { CustomerCombobox } from '@/components/CustomerCombobox';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useWorkspaceRole } from '@/hooks/useWorkspaceRole';
import { api } from '@/lib/api';
import type { ProductJsonld } from '@/lib/catalog';
import { apiErrorText } from '@/lib/erpSettings';
import { useWorkspaceModules } from '@/lib/modules';
import { deleteSupplierProduct, fetchSupplierProducts, saveSupplierProduct, type SupplierProduct, type SupplierProductInput } from '@/lib/purchasing';
import { useCapability } from '@/lib/sales';
import { formatQuantity, parseQuantity } from '@/lib/stock';

type Names = Record<string, string>;

/** Suppliers of an article and when to reorder it (module purchasing, E6a). */
export function ProductSuppliersCard({ product, onChange }: { product: ProductJsonld; onChange: () => void }) {
  const { t } = useTranslation();
  const { isEnabled } = useWorkspaceModules();
  const on = isEnabled('purchasing');
  const { allowed: canBuy, isLoading: buyLoading } = useCapability('purchasing.create');
  const { isAdmin } = useWorkspaceRole();
  const [rows, setRows] = useState<SupplierProduct[] | null>(null);
  const [names, setNames] = useState<Names>({});
  const [editing, setEditing] = useState<SupplierProduct | 'new' | null>(null);

  const load = useCallback(() => {
    if (!on || !product['@id']) return;
    fetchSupplierProducts(product['@id'])
      .then(async (r) => {
        setRows(r);
        const missing = [...new Set(r.map((x) => x.supplier))];
        const entries = await Promise.all(missing.map(async (iri) => [iri, (await api.get<{ name: string }>(iri.replace(/^\/v1/, ''))).data.name] as const).map((p) => p.catch(() => null)));
        setNames(Object.fromEntries(entries.filter((e): e is readonly [string, string] => e !== null)));
      })
      .catch(() => setRows([]));
  }, [on, product]);
  useEffect(load, [load]);

  if (!on) return null;
  const buyBlocker = buyLoading ? undefined : !canBuy ? t('purchasing.no_right') : undefined;

  const remove = async (row: SupplierProduct) => {
    try {
      await deleteSupplierProduct(row.id);
      toast.success(t('purchasing.supplier_removed'));
      load();
    } catch (e) {
      toast.error(apiErrorText(e) ?? t('purchasing.save_failed'));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Truck className="size-4 text-muted-foreground" />
          {t('purchasing.card_title')}
        </CardTitle>
        <CardDescription>{t('purchasing.card_intro')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ReorderFields product={product} canEdit={isAdmin} onSaved={onChange} />

        {rows !== null && rows.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('purchasing.supplier')}</TableHead>
                <TableHead>{t('purchasing.supplier_sku')}</TableHead>
                <TableHead className="text-right">{t('purchasing.price')}</TableHead>
                <TableHead className="text-right">{t('purchasing.min_order')}</TableHead>
                <TableHead className="text-right">{t('purchasing.pack_size')}</TableHead>
                <TableHead className="text-right">{t('purchasing.lead_time')}</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    {names[r.supplier] ?? '…'}
                    {r.preferred ? (
                      <Badge variant="secondary" className="ml-2 gap-1">
                        <Star className="size-3" />
                        {t('purchasing.preferred')}
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{r.supplierSku ?? '–'}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.purchasePriceNet === null ? '–' : `${formatQuantity(r.purchasePriceNet)} ${r.currency}`}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.minOrderQuantity === null ? '–' : formatQuantity(r.minOrderQuantity)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.packSize === null ? '–' : formatQuantity(r.packSize)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.leadTimeDays === null ? '–' : t('purchasing.days', { count: r.leadTimeDays })}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Button size="sm" variant="ghost" disabled={buyBlocker !== undefined} title={buyBlocker} aria-label={t('purchasing.edit_supplier', { name: names[r.supplier] ?? '' })} onClick={() => setEditing(r)}>
                      <Pencil className="size-4" />
                    </Button>
                    <Button size="sm" variant="ghost" disabled={buyBlocker !== undefined} title={buyBlocker} aria-label={t('purchasing.remove_supplier', { name: names[r.supplier] ?? '' })} onClick={() => remove(r)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : rows !== null ? (
          <p className="text-sm text-muted-foreground">{t('purchasing.no_suppliers')}</p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" size="sm" disabled={buyBlocker !== undefined || buyLoading} onClick={() => setEditing('new')}>
            <Plus className="size-4" />
            {t('purchasing.add_supplier')}
          </Button>
          {buyBlocker ? <span className="text-xs text-muted-foreground">{buyBlocker}</span> : null}
        </div>
      </CardContent>
      {editing !== null ? (
        <SupplierDialog
          product={product}
          row={editing === 'new' ? null : editing}
          firstOne={(rows ?? []).length === 0}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      ) : null}
    </Card>
  );
}

/** Mindestbestand and order quantity; article fields, so owners and admins edit them. */
function ReorderFields({ product, canEdit, onSaved }: { product: ProductJsonld; canEdit: boolean; onSaved: () => void }) {
  const { t } = useTranslation();
  const initial = { reorderPoint: product.reorderPoint ? formatQuantity(product.reorderPoint) : '', reorderQuantity: product.reorderQuantity ? formatQuantity(product.reorderQuantity) : '' };
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = form.reorderPoint !== initial.reorderPoint || form.reorderQuantity !== initial.reorderQuantity;

  const save = async () => {
    const point = form.reorderPoint.trim() === '' ? null : parseQuantity(form.reorderPoint);
    const qty = form.reorderQuantity.trim() === '' ? null : parseQuantity(form.reorderQuantity);
    if ((form.reorderPoint.trim() !== '' && (point === null || point.startsWith('-'))) || (form.reorderQuantity.trim() !== '' && (qty === null || qty.startsWith('-') || Number(qty) === 0))) {
      setError(t('purchasing.reorder_invalid'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/products/${product.id}`, { reorderPoint: point, reorderQuantity: qty }, { headers: { 'Content-Type': 'application/merge-patch+json' } });
      toast.success(t('purchasing.reorder_saved'));
      onSaved();
    } catch (e) {
      setError(apiErrorText(e) ?? t('purchasing.save_failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="reorder-point">{t('purchasing.reorder_point')}</Label>
          <Input id="reorder-point" className="w-32 text-right" inputMode="decimal" disabled={!canEdit} value={form.reorderPoint} onChange={(e) => setForm((f) => ({ ...f, reorderPoint: e.target.value }))} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="reorder-qty">{t('purchasing.reorder_quantity')}</Label>
          <Input id="reorder-qty" className="w-32 text-right" inputMode="decimal" disabled={!canEdit} value={form.reorderQuantity} onChange={(e) => setForm((f) => ({ ...f, reorderQuantity: e.target.value }))} />
        </div>
        {canEdit ? (
          <Button size="sm" disabled={!dirty || busy} onClick={save}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('action.save')}
          </Button>
        ) : (
          <span className="pb-2 text-xs text-muted-foreground">{t('purchasing.reorder_no_right')}</span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t('purchasing.reorder_hint')}</p>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function SupplierDialog({ product, row, firstOne, onClose, onSaved }: { product: ProductJsonld; row: SupplierProduct | null; firstOne: boolean; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [supplier, setSupplier] = useState<string | null>(row?.supplier ?? null);
  const [form, setForm] = useState({
    supplierSku: row?.supplierSku ?? '',
    purchasePriceNet: row?.purchasePriceNet ? formatQuantity(row.purchasePriceNet) : '',
    currency: row?.currency ?? product.currency ?? 'EUR',
    minOrderQuantity: row?.minOrderQuantity ? formatQuantity(row.minOrderQuantity) : '',
    packSize: row?.packSize ? formatQuantity(row.packSize) : '',
    leadTimeDays: row?.leadTimeDays?.toString() ?? '',
    preferred: row?.preferred ?? firstOne,
  });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const decimal = (v: string) => (v.trim() === '' ? null : (parseQuantity(v) ?? v.trim()));

  const save = async () => {
    if (!supplier) {
      setErrors({ supplier: t('purchasing.choose_supplier') });
      return;
    }
    setBusy(true);
    setErrors({});
    const input: SupplierProductInput = {
      product: product['@id'] ?? '',
      supplier,
      supplierSku: form.supplierSku.trim() || null,
      purchasePriceNet: decimal(form.purchasePriceNet),
      currency: form.currency.trim().toUpperCase() || 'EUR',
      minOrderQuantity: decimal(form.minOrderQuantity),
      packSize: decimal(form.packSize),
      leadTimeDays: form.leadTimeDays.trim() === '' ? null : Number.parseInt(form.leadTimeDays, 10),
      preferred: form.preferred,
    };
    try {
      await saveSupplierProduct(input, row?.id);
      toast.success(t('purchasing.supplier_saved'));
      onSaved();
    } catch (e) {
      const violations = (e as { response?: { data?: { violations?: { propertyPath: string; message: string }[] } } }).response?.data?.violations;
      if (violations?.length) setErrors(Object.fromEntries(violations.map((v) => [v.propertyPath, v.message])));
      else toast.error(apiErrorText(e) ?? t('purchasing.save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const err = (k: string) => (errors[k] ? <p className="text-xs text-destructive">{errors[k]}</p> : null);

  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{row ? t('purchasing.edit_supplier_title') : t('purchasing.add_supplier')}</DialogTitle>
          <DialogDescription>{t('purchasing.dialog_hint')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <Label>{t('purchasing.supplier')}</Label>
            <CustomerCombobox value={supplier} onChange={setSupplier} vendorsOnly disabled={row !== null} aria-label={t('purchasing.supplier')} placeholder={t('purchasing.choose_supplier')} />
            {err('supplier')}
          </div>
          <div className="space-y-1">
            <Label htmlFor="sp-sku">{t('purchasing.supplier_sku')}</Label>
            <Input id="sp-sku" value={form.supplierSku} maxLength={64} onChange={set('supplierSku')} />
            {err('supplierSku')}
          </div>
          <div className="space-y-1">
            <Label htmlFor="sp-price">{t('purchasing.price_net')}</Label>
            <div className="flex gap-2">
              <Input id="sp-price" className="text-right" inputMode="decimal" value={form.purchasePriceNet} onChange={set('purchasePriceNet')} />
              <Input className="w-20 uppercase" aria-label={t('purchasing.currency')} maxLength={3} value={form.currency} onChange={set('currency')} />
            </div>
            {err('purchasePriceNet')}
            {err('currency')}
          </div>
          <div className="space-y-1">
            <Label htmlFor="sp-min">{t('purchasing.min_order')}</Label>
            <Input id="sp-min" className="text-right" inputMode="decimal" value={form.minOrderQuantity} onChange={set('minOrderQuantity')} />
            {err('minOrderQuantity')}
          </div>
          <div className="space-y-1">
            <Label htmlFor="sp-pack">{t('purchasing.pack_size')}</Label>
            <Input id="sp-pack" className="text-right" inputMode="decimal" value={form.packSize} onChange={set('packSize')} />
            {err('packSize')}
          </div>
          <div className="space-y-1">
            <Label htmlFor="sp-lead">{t('purchasing.lead_time_days')}</Label>
            <Input id="sp-lead" className="text-right" inputMode="numeric" value={form.leadTimeDays} onChange={set('leadTimeDays')} />
            {err('leadTimeDays')}
          </div>
          <div className="flex items-center gap-2 self-end pb-2">
            <Checkbox id="sp-preferred" checked={form.preferred} onCheckedChange={(v) => setForm((f) => ({ ...f, preferred: v === true }))} />
            <Label htmlFor="sp-preferred" className="font-normal">
              {t('purchasing.preferred_label')}
            </Label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button disabled={busy} onClick={save}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('action.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
