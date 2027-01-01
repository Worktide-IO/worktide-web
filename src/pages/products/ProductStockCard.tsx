import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, PackageMinus, PackagePlus, Undo2, Warehouse as WarehouseIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useWorkspaceRole } from '@/hooks/useWorkspaceRole';
import { api } from '@/lib/api';
import type { ProductJsonld } from '@/lib/catalog';
import { apiErrorText } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import type { Row } from '@/lib/refine';
import { useCapability } from '@/lib/sales';
import { BOOKING_KINDS, capabilityFor, fetchLevels, fetchMovements, fetchStockRow, fetchWarehouses, formatQuantity, type BookingKind, type StockLevel, type StockMovement, type StockRow, type Warehouse } from '@/lib/stock';

import { StockBookingDialog } from '../stock/StockBookingDialog';

const KIND_ICON = { receipt: PackagePlus, return: Undo2, transfer: ArrowLeftRight, adjustment: PackageMinus } as const;

/**
 * Bestand on the article (module inventory, E5b): tracking on/off, the
 * level per warehouse, the latest journal lines and booking right here.
 * Hidden while the module is off.
 */
export function ProductStockCard({ product, onChange }: { product: Row<ProductJsonld>; onChange: () => void }) {
  const { t } = useTranslation();
  // Switching tracking is an article edit (owner/admin), like the article form itself.
  const { isAdmin: canEdit } = useWorkspaceRole();
  const { isEnabled } = useWorkspaceModules();
  const on = isEnabled('inventory');
  const { allowed: canBook } = useCapability('inventory.book');
  const { allowed: canAdjust } = useCapability('inventory.adjust');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [movements, setMovements] = useState<StockMovement[] | null>(null);
  const [levels, setLevels] = useState<StockLevel[]>([]);
  const [row, setRow] = useState<StockRow | null>(null);
  const [booking, setBooking] = useState<BookingKind | null>(null);
  const [switching, setSwitching] = useState(false);
  const tracked = Boolean(product.stockTracked);

  const load = useCallback(() => {
    if (!on) return;
    fetchWarehouses().then(setWarehouses).catch(() => setWarehouses([]));
    if (!tracked) return;
    fetchMovements(product['@id']).then(setMovements).catch(() => setMovements([]));
    fetchLevels(product['@id']).then(setLevels).catch(() => setLevels([]));
    fetchStockRow(product['@id']).then(setRow).catch(() => setRow(null));
  }, [on, tracked, product]);
  useEffect(load, [load]);

  if (!on) return null;

  const toggle = async (value: boolean) => {
    setSwitching(true);
    try {
      await api.patch(`/products/${product.id}`, { stockTracked: value }, { headers: { 'Content-Type': 'application/merge-patch+json' } });
      toast.success(value ? t('stock.tracking_on') : t('stock.tracking_off'));
      onChange();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('stock.tracking_failed'));
    } finally {
      setSwitching(false);
    }
  };

  const name = (iri: string) => warehouses.find((w) => w['@id'] === iri)?.name ?? '–';
  const unit = product.unit ? t(`unit.${product.unit}`, { defaultValue: product.unit }) : '';
  const active = warehouses.filter((w) => w.active);
  const blocker = (k: BookingKind) =>
    !(capabilityFor(k) === 'inventory.adjust' ? canAdjust : canBook) ? t('stock.no_right') : k === 'transfer' && active.length < 2 ? t('stock.transfer_needs_two') : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <WarehouseIcon className="size-4 text-muted-foreground" />
          {t('stock.card_title')}
        </CardTitle>
        <CardDescription>{tracked ? t('stock.card_tracked') : t('stock.card_untracked')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Switch id="stock-tracked" checked={tracked} disabled={!canEdit || switching} onCheckedChange={toggle} />
          <Label htmlFor="stock-tracked">{t('stock.track')}</Label>
          {!canEdit ? <span className="text-sm text-muted-foreground">{t('stock.track_no_right')}</span> : null}
          {tracked ? (
            <span className="ml-auto flex flex-wrap gap-x-4 text-sm">
              <span>
                {t('stock.total')}: <span className="font-medium tabular-nums">{formatQuantity(row?.total ?? product.stockQty)}</span> {unit}
              </span>
              {row ? (
                <>
                  <span title={t('stock.reserved_hint')}>
                    {t('stock.reserved')}: <span className="font-medium tabular-nums">{formatQuantity(row.reserved)}</span>
                  </span>
                  <span className={row.available.startsWith('-') ? 'text-destructive' : undefined}>
                    {t('stock.available')}: <span className="font-medium tabular-nums">{formatQuantity(row.available)}</span>
                    {row.available.startsWith('-') ? ` (${t('stock.backorder')})` : null}
                  </span>
                </>
              ) : null}
            </span>
          ) : null}
        </div>

        {tracked ? (
          <>
            <div className="flex flex-wrap gap-2">
              {BOOKING_KINDS.map((k) => {
                const Icon = KIND_ICON[k];
                const b = blocker(k);
                return (
                  <Button key={k} size="sm" variant="outline" disabled={b !== null} title={b ?? undefined} onClick={() => setBooking(k)}>
                    <Icon className="size-4" />
                    {t(`stock.kind_${k}`)}
                  </Button>
                );
              })}
            </div>
            {levels.length > 0 ? (
              <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                {levels.map((l) => (
                  <div key={l['@id']} className="rounded-md border px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{name(l.warehouse)}</dt>
                    <dd className="tabular-nums">
                      {formatQuantity(l.quantity)} {unit}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {movements && movements.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('stock.booked_on')}</TableHead>
                    <TableHead>{t('stock.reason')}</TableHead>
                    <TableHead>{t('stock.warehouse')}</TableHead>
                    <TableHead className="text-right">{t('stock.quantity')}</TableHead>
                    <TableHead className="text-right">{t('stock.level_after')}</TableHead>
                    <TableHead>{t('stock.note')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {movements.map((m) => (
                    <TableRow key={m['@id']}>
                      <TableCell className="whitespace-nowrap">{formatDate(m.bookedOn)}</TableCell>
                      <TableCell>{t(`stock.reason_${m.reason}`)}</TableCell>
                      <TableCell>{name(m.warehouse)}</TableCell>
                      <TableCell className={`text-right tabular-nums ${Number(m.quantity) < 0 ? 'text-destructive' : ''}`}>
                        {Number(m.quantity) > 0 ? '+' : ''}
                        {formatQuantity(m.quantity)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatQuantity(m.levelAfter)}</TableCell>
                      <TableCell className="max-w-64 truncate text-muted-foreground">{m.note}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : movements ? (
              <p className="text-sm text-muted-foreground">{t('stock.no_movements')}</p>
            ) : null}
            <Link to="/stock" className="text-sm text-primary underline underline-offset-2">
              {t('stock.to_stock')}
            </Link>
          </>
        ) : null}
      </CardContent>
      {booking ? (
        <StockBookingDialog
          kind={booking}
          product={{ '@id': product['@id'], name: product.name, sku: product.sku, unit: product.unit }}
          warehouses={warehouses}
          onClose={() => setBooking(null)}
          onBooked={() => {
            setBooking(null);
            onChange();
            load();
          }}
        />
      ) : null}
    </Card>
  );
}
