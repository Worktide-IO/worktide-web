import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, ClipboardList, Loader2, PackageMinus, PackagePlus, Pencil, Plus, Search, Undo2, Warehouse as WarehouseIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiErrorText } from '@/lib/erpSettings';
import { useWorkspaceModules } from '@/lib/modules';
import { useCapability } from '@/lib/sales';
import {
  BOOKING_KINDS,
  capabilityFor,
  fetchStockOverview,
  fetchWarehouses,
  formatQuantity,
  saveWarehouse,
  type BookingKind,
  type StockRow,
  type Warehouse,
} from '@/lib/stock';

import { StockBookingDialog } from './StockBookingDialog';

const KIND_ICON = { receipt: PackagePlus, return: Undo2, transfer: ArrowLeftRight, adjustment: PackageMinus } as const;
const PAGE_SIZE = 50;

/**
 * Lager (module inventory, E5b): stock per article and warehouse, bookings
 * by hand (receipt, return, transfer, correction) and the warehouses
 * themselves. Stock is the sum of the journal; nothing here edits a number
 * directly.
 */
export function StockPage() {
  const { t } = useTranslation();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('inventory');
  const purchasing = isEnabled('purchasing');
  const { allowed: canBook } = useCapability('inventory.book');
  const { allowed: canAdjust } = useCapability('inventory.adjust');
  const [warehouses, setWarehouses] = useState<Warehouse[] | null>(null);
  const [rows, setRows] = useState<StockRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [booking, setBooking] = useState<{ kind: BookingKind; row?: StockRow } | null>(null);
  const [editing, setEditing] = useState<Partial<Warehouse> | null>(null);

  useEffect(() => {
    document.title = `${t('stock.title')} · Worktide`;
  }, [t]);
  useEffect(() => {
    const h = setTimeout(() => {
      setDebounced(query.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(h);
  }, [query]);

  const loadWarehouses = useCallback(() => {
    if (!on) return;
    fetchWarehouses().then(setWarehouses).catch(() => setWarehouses([]));
  }, [on]);
  const loadRows = useCallback(() => {
    if (!on) return;
    fetchStockOverview(debounced, page, PAGE_SIZE)
      .then((r) => {
        setRows(r.member);
        setTotal(r.totalItems);
      })
      .catch(() => setRows([]));
  }, [on, debounced, page]);
  useEffect(loadWarehouses, [loadWarehouses]);
  useEffect(loadRows, [loadRows]);

  if (!modulesLoading && !on) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {t('stock.no_module')}{' '}
          <Link to="/modules" className="text-primary underline underline-offset-2">
            {t('erp_settings.to_modules')}
          </Link>
        </CardContent>
      </Card>
    );
  }

  const shown = (warehouses ?? []).filter((w) => w.active);
  const allowedKind = (k: BookingKind) => (capabilityFor(k) === 'inventory.adjust' ? canAdjust : canBook);
  const kindBlocker = (k: BookingKind) =>
    !allowedKind(k) ? t('stock.no_right') : k === 'transfer' && shown.length < 2 ? t('stock.transfer_needs_two') : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl">
            <WarehouseIcon className="size-6 text-muted-foreground" />
            {t('stock.title')}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('stock.intro')}</p>
        </div>
        <div className="flex max-w-xl flex-wrap justify-end gap-2">
          {BOOKING_KINDS.map((k) => {
            const Icon = KIND_ICON[k];
            const blocker = kindBlocker(k);
            return (
              <Button key={k} variant={k === 'receipt' ? 'default' : 'outline'} disabled={blocker !== null || warehouses === null} title={blocker ?? undefined} onClick={() => setBooking({ kind: k })}>
                <Icon className="size-4" />
                {t(`stock.kind_${k}`)}
              </Button>
            );
          })}
          <Button variant="outline" asChild>
            <Link to="/stocktakes">
              <ClipboardList className="size-4" />
              {t('stock.to_stocktakes')}
            </Link>
          </Button>
          {warehouses !== null && shown.length < 2 && canBook ? <p className="w-full text-right text-xs text-muted-foreground">{t('stock.transfer_needs_two')}</p> : null}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="text-base">{t('stock.list_title')}</CardTitle>
              <p className="mt-1 max-w-2xl text-xs text-muted-foreground">{t('stock.reserved_hint')}</p>
            </div>
            <div className="relative w-64">
              <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
              <Input className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('stock.search')} aria-label={t('stock.search')} />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {rows === null || warehouses === null ? (
              <Skeleton className="m-4 h-32" />
            ) : rows.length === 0 ? (
              <p className="px-6 py-6 text-sm text-muted-foreground">{debounced ? t('stock.nothing_found') : t('stock.empty')}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('stock.article')}</TableHead>
                    {shown.map((w) => (
                      <TableHead key={w['@id']} className="text-right">
                        {w.name}
                      </TableHead>
                    ))}
                    <TableHead className="text-right">{t('stock.total')}</TableHead>
                    <TableHead className="text-right">{t('stock.reserved')}</TableHead>
                    <TableHead className="text-right">{t('stock.available')}</TableHead>
                    {purchasing ? <TableHead className="text-right">{t('stock.on_order')}</TableHead> : null}
                    <TableHead className="w-0" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <Link to={`/produkte/${r.id}`} className="text-primary hover:underline">
                          {r.name}
                        </Link>
                        {r.sku ? <span className="ml-2 font-mono text-xs text-muted-foreground">{r.sku}</span> : null}
                      </TableCell>
                      {shown.map((w) => (
                        <TableCell key={w['@id']} className="text-right tabular-nums">
                          {r.levels[w['@id']] !== undefined ? formatQuantity(r.levels[w['@id']]) : <span className="text-muted-foreground">–</span>}
                        </TableCell>
                      ))}
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatQuantity(r.total)} <span className="text-xs font-normal text-muted-foreground">{t(`unit.${r.unit}`, { defaultValue: r.unit })}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatQuantity(r.reserved)}</TableCell>
                      <AvailableCell value={r.available} />
                      {purchasing ? <TableCell className="text-right tabular-nums">{Number(r.onOrder) === 0 ? <span className="text-muted-foreground">–</span> : formatQuantity(r.onOrder)}</TableCell> : null}
                      <TableCell>
                        <Button size="sm" variant="ghost" disabled={!canBook} title={canBook ? undefined : t('stock.no_right')} onClick={() => setBooking({ kind: 'receipt', row: r })} aria-label={t('stock.receipt_for', { name: r.name })}>
                          <PackagePlus className="size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {total > PAGE_SIZE ? (
              <div className="flex items-center justify-end gap-2 px-4 py-3 text-sm text-muted-foreground">
                {t('stock.page', { page, pages: Math.ceil(total / PAGE_SIZE) })}
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  {t('stock.prev')}
                </Button>
                <Button size="sm" variant="outline" disabled={page * PAGE_SIZE >= total} onClick={() => setPage((p) => p + 1)}>
                  {t('stock.next')}
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="self-start">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{t('stock.warehouses')}</CardTitle>
            <Button size="sm" variant="outline" disabled={!canAdjust} title={canAdjust ? undefined : t('stock.no_right_warehouses')} onClick={() => setEditing({ active: true })}>
              <Plus className="size-4" />
              {t('stock.new_warehouse')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-1">
            {(warehouses ?? []).map((w) => (
              <div key={w['@id']} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
                <div className="min-w-0">
                  <span className={w.active ? '' : 'text-muted-foreground line-through'}>{w.name}</span>
                  <span className="ml-2 font-mono text-xs text-muted-foreground">{w.code}</span>
                  {w.isDefault ? (
                    <Badge variant="secondary" className="ml-2">
                      {t('stock.default')}
                    </Badge>
                  ) : null}
                </div>
                <Button size="icon" variant="ghost" className="size-7" disabled={!canAdjust} onClick={() => setEditing(w)} aria-label={t('stock.edit_warehouse', { name: w.name })}>
                  <Pencil className="size-3.5" />
                </Button>
              </div>
            ))}
            {!canAdjust ? <p className="pt-2 text-xs text-muted-foreground">{t('stock.no_right_warehouses')}</p> : null}
          </CardContent>
        </Card>
      </div>

      {booking && warehouses ? (
        <StockBookingDialog
          kind={booking.kind}
          product={booking.row ? { '@id': booking.row.product, name: booking.row.name, sku: booking.row.sku, unit: booking.row.unit } : undefined}
          warehouses={warehouses}
          onClose={() => setBooking(null)}
          onBooked={() => {
            setBooking(null);
            loadRows();
          }}
        />
      ) : null}
      {editing ? (
        <WarehouseDialog
          warehouse={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            loadWarehouses();
            loadRows();
          }}
        />
      ) : null}
    </div>
  );
}

function WarehouseDialog({ warehouse, onClose, onSaved }: { warehouse: Partial<Warehouse>; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [form, setForm] = useState(warehouse);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Warehouse>) => setForm((f) => ({ ...f, ...patch }));
  const wasDefault = Boolean(warehouse.isDefault);
  const blocker = !(form.name ?? '').trim() ? t('stock.warehouse_name_required') : !/^[A-Za-z0-9][A-Za-z0-9_-]{0,11}$/.test(form.code ?? '') ? t('stock.warehouse_code_hint') : null;

  const save = async () => {
    setSaving(true);
    try {
      await saveWarehouse(form);
      toast.success(t('stock.warehouse_saved'));
      onSaved();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('stock.warehouse_save_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{warehouse['@id'] ? t('stock.edit_warehouse', { name: warehouse.name }) : t('stock.new_warehouse')}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
          <div className="grid gap-1.5">
            <Label htmlFor="wh-name">{t('stock.warehouse_name')}</Label>
            <Input id="wh-name" value={form.name ?? ''} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="wh-code">{t('stock.warehouse_code')}</Label>
            <Input id="wh-code" className="font-mono uppercase" value={form.code ?? ''} maxLength={12} onChange={(e) => set({ code: e.target.value.toUpperCase() })} />
          </div>
          <div className="flex items-center gap-2">
            <Switch id="wh-default" checked={form.isDefault ?? false} disabled={wasDefault} onCheckedChange={(v) => set({ isDefault: v, active: v ? true : form.active })} />
            <Label htmlFor="wh-default">{t('stock.default_warehouse')}</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="wh-active" checked={form.active ?? true} disabled={wasDefault || form.isDefault} onCheckedChange={(v) => set({ active: v })} />
            <Label htmlFor="wh-active">{t('stock.warehouse_active')}</Label>
          </div>
          {wasDefault ? <p className="text-xs text-muted-foreground sm:col-span-2">{t('stock.default_hint')}</p> : null}
        </div>
        <DialogFooter className="items-center">
          {blocker ? <span className="mr-auto text-sm text-muted-foreground">{blocker}</span> : null}
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={save} disabled={saving || blocker !== null}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('action.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Available stock; below zero it is a back order, said in words and not only in red. */
function AvailableCell({ value }: { value: string }) {
  const { t } = useTranslation();
  const short = value.startsWith('-');
  return (
    <TableCell className={`text-right tabular-nums ${short ? 'font-medium text-destructive' : ''}`}>
      {formatQuantity(value)}
      {short ? <span className="ml-1 text-xs">({t('stock.backorder')})</span> : null}
    </TableCell>
  );
}
