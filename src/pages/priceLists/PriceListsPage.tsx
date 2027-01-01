import { useTranslation } from 'react-i18next';
import { Loader2, Plus, Tags, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { ProductPicker } from '@/components/ProductPicker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import {
  deletePriceListEntry,
  fetchPriceListEntries,
  fetchPriceLists,
  parseMoney,
  savePriceList,
  savePriceListEntry,
  type PriceList,
  type PriceListEntry,
} from '@/lib/articles';
import type { ProductJsonld } from '@/lib/catalog';
import { apiErrorText } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { formatMoney } from '@/lib/money';
import { useWorkspaceModules } from '@/lib/modules';
import type { Row } from '@/lib/refine';
import { useCapability } from '@/lib/sales';

type ProductInfo = { name: string; sku: string | null };

/**
 * Preislisten (E5a): prices per article and minimum quantity that differ
 * from the article price. A customer points at one list (customer form); a
 * new document line takes the list's price.
 */
export function PriceListsPage() {
  const { t } = useTranslation();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('sales');
  const { allowed: canManage } = useCapability('catalog.manage');
  const [lists, setLists] = useState<PriceList[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Partial<PriceList> | null>(null);

  useEffect(() => {
    document.title = `${t('price_lists.title')} · Worktide`;
  }, [t]);

  const load = useCallback(async () => {
    const l = await fetchPriceLists();
    setLists(l);
    setSelected((s) => (s && l.some((x) => x['@id'] === s) ? s : (l[0]?.['@id'] ?? null)));
  }, []);

  useEffect(() => {
    if (!on) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; setState runs after the API await
    load().catch((err) => toast.error(apiErrorText(err) ?? t('price_lists.load_failed')));
  }, [on, load, t]);

  if (!modulesLoading && !on) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {t('price_lists.no_module')}{' '}
          <Link to="/modules" className="text-primary underline underline-offset-2">
            {t('erp_settings.to_modules')}
          </Link>
        </CardContent>
      </Card>
    );
  }

  const current = lists?.find((l) => l['@id'] === selected) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl">
            <Tags className="size-6 text-muted-foreground" />
            {t('price_lists.title')}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('price_lists.intro')}</p>
        </div>
        <Button
          onClick={() => setEditing({ name: '', currency: 'EUR', active: true, validFrom: null, validTo: null })}
          disabled={!canManage}
          title={canManage ? undefined : t('price_lists.no_right')}
        >
          <Plus className="size-4" />
          {t('price_lists.new')}
        </Button>
      </div>

      {lists === null ? (
        <Skeleton className="h-40" />
      ) : lists.length === 0 ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">{t('price_lists.empty')}</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
          <Card className="h-fit">
            <CardContent className="p-2">
              <ul className="space-y-1">
                {lists.map((l) => (
                  <li key={l['@id']}>
                    <button
                      type="button"
                      onClick={() => setSelected(l['@id'])}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-muted ${l['@id'] === selected ? 'bg-muted font-medium' : ''}`}
                    >
                      <span className="truncate">{l.name}</span>
                      <span className="flex items-center gap-1">
                        {!l.active ? <Badge variant="outline">{t('price_lists.inactive')}</Badge> : null}
                        <span className="text-xs text-muted-foreground">{l.currency}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          {current ? <EntriesCard key={current['@id']} list={current} canManage={canManage} onEdit={() => setEditing(current)} /> : null}
        </div>
      )}

      {editing ? (
        <ListDialog
          list={editing}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            setEditing(null);
            await load();
            setSelected(saved['@id']);
          }}
        />
      ) : null}
    </div>
  );
}

function ListDialog({ list, onClose, onSaved }: { list: Partial<PriceList>; onClose: () => void; onSaved: (l: PriceList) => void }) {
  const { t } = useTranslation();
  const [form, setForm] = useState(list);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<PriceList>) => setForm((f) => ({ ...f, ...patch }));

  const save = async () => {
    setSaving(true);
    try {
      onSaved(await savePriceList(form));
      toast.success(t('price_lists.saved'));
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('price_lists.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{list['@id'] ? t('price_lists.edit') : t('price_lists.new')}</DialogTitle>
        </DialogHeader>
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="pl-name">{t('price_lists.name')}</Label>
            <Input id="pl-name" value={form.name ?? ''} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pl-currency">{t('price_lists.currency')}</Label>
            <Select value={form.currency ?? 'EUR'} onValueChange={(v) => set({ currency: v })} disabled={Boolean(list['@id'])}>
              <SelectTrigger id="pl-currency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {['EUR', 'CHF'].map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex h-9 items-center gap-2">
            <Switch id="pl-active" checked={form.active ?? true} onCheckedChange={(v) => set({ active: v })} />
            <Label htmlFor="pl-active">{t('price_lists.active')}</Label>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pl-from">{t('price_lists.valid_from')}</Label>
            <Input id="pl-from" type="date" value={form.validFrom?.slice(0, 10) ?? ''} onChange={(e) => set({ validFrom: e.target.value || null })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pl-to">{t('price_lists.valid_to')}</Label>
            <Input id="pl-to" type="date" value={form.validTo?.slice(0, 10) ?? ''} onChange={(e) => set({ validTo: e.target.value || null })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={save} disabled={saving || !(form.name ?? '').trim()} title={(form.name ?? '').trim() ? undefined : t('price_lists.name_required')}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('action.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EntriesCard({ list, canManage, onEdit }: { list: PriceList; canManage: boolean; onEdit: () => void }) {
  const { t } = useTranslation();
  const [entries, setEntries] = useState<PriceListEntry[] | null>(null);
  const [products, setProducts] = useState<Record<string, ProductInfo>>({});
  const [adding, setAdding] = useState<{ product: Row<ProductJsonld>; minQuantity: string; price: string } | null>(null);

  const load = useCallback(async () => {
    const rows = await fetchPriceListEntries(list['@id']);
    setEntries(rows);
    const missing = [...new Set(rows.map((r) => r.product))];
    const info: Record<string, ProductInfo> = {};
    await Promise.all(
      missing.map(async (iri) => {
        try {
          const r = await api.get<ProductInfo>(iri.replace(/^\/v1/, ''));
          info[iri] = { name: r.data.name, sku: r.data.sku };
        } catch {
          info[iri] = { name: '—', sku: null };
        }
      }),
    );
    setProducts(info);
  }, [list]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; setState runs after the API await
    load().catch((err) => toast.error(apiErrorText(err) ?? t('price_lists.load_failed')));
  }, [load, t]);

  const add = async () => {
    if (!adding) return;
    const price = parseMoney(adding.price);
    if (price === null || Number.isNaN(price) || price < 0) {
      toast.error(t('price_lists.price_invalid'));
      return;
    }
    try {
      await savePriceListEntry({ priceList: list['@id'], product: adding.product['@id'], minQuantity: adding.minQuantity.replace(',', '.') || '1', priceMinor: price });
      setAdding(null);
      await load();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('price_lists.save_failed'));
    }
  };

  const remove = async (e: PriceListEntry) => {
    try {
      await deletePriceListEntry(e['@id']);
      await load();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('price_lists.save_failed'));
    }
  };

  const sorted = [...(entries ?? [])].sort(
    (a, b) => (products[a.product]?.name ?? '').localeCompare(products[b.product]?.name ?? '') || Number(a.minQuantity) - Number(b.minQuantity),
  );
  const period = [list.validFrom ? t('price_lists.from_date', { date: formatDate(list.validFrom) }) : null, list.validTo ? t('price_lists.to_date', { date: formatDate(list.validTo) }) : null]
    .filter(Boolean)
    .join(' ');

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">{list.name}</CardTitle>
          <CardDescription>
            {list.currency}
            {period ? ` · ${period}` : ''}
          </CardDescription>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onEdit} disabled={!canManage} title={canManage ? undefined : t('price_lists.no_right')}>
            {t('action.edit')}
          </Button>
          <ProductPicker
            disabled={!canManage}
            label={t('price_lists.add_price')}
            onPick={(p) => setAdding({ product: p, minQuantity: '1', price: p.priceCents != null ? (p.priceCents / 100).toFixed(2).replace('.', ',') : '' })}
          />
        </div>
      </CardHeader>
      {entries === null ? (
        <CardContent>
          <Skeleton className="h-16" />
        </CardContent>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('price_lists.col_article')}</TableHead>
              <TableHead className="text-right">{t('price_lists.col_from_qty')}</TableHead>
              <TableHead className="text-right">{t('price_lists.col_price')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {adding ? (
              <TableRow>
                <TableCell>
                  {adding.product.name}
                  {adding.product.sku ? <span className="ml-2 font-mono text-xs text-muted-foreground">{adding.product.sku}</span> : null}
                </TableCell>
                <TableCell className="text-right">
                  <Input
                    aria-label={t('price_lists.col_from_qty')}
                    className="ml-auto w-24 text-right"
                    inputMode="decimal"
                    value={adding.minQuantity}
                    onChange={(e) => setAdding({ ...adding, minQuantity: e.target.value })}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <Input
                    aria-label={t('price_lists.col_price')}
                    className="ml-auto w-28 text-right"
                    inputMode="decimal"
                    autoFocus
                    value={adding.price}
                    onChange={(e) => setAdding({ ...adding, price: e.target.value })}
                    onKeyDown={(e) => e.key === 'Enter' && void add()}
                  />
                </TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <Button size="sm" onClick={add}>
                    {t('action.save')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setAdding(null)}>
                    {t('action.cancel')}
                  </Button>
                </TableCell>
              </TableRow>
            ) : null}
            {sorted.map((e) => (
              <TableRow key={e['@id']}>
                <TableCell>
                  {products[e.product]?.name ?? '…'}
                  {products[e.product]?.sku ? <span className="ml-2 font-mono text-xs text-muted-foreground">{products[e.product]?.sku}</span> : null}
                </TableCell>
                <TableCell className="text-right tabular-nums">{e.minQuantity.replace('.', ',')}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(e.priceMinor, list.currency)}</TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    disabled={!canManage}
                    onClick={() => remove(e)}
                    aria-label={t('price_lists.remove', { article: products[e.product]?.name ?? '' })}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {sorted.length === 0 && !adding ? (
              <TableRow>
                <TableCell colSpan={4} className="text-sm text-muted-foreground">
                  {t('price_lists.no_entries')}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}
