import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { ProductPicker } from '@/components/ProductPicker';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { apiErrorText } from '@/lib/erpSettings';
import { bookStock, parseQuantity, type BookingKind, type StockMovement, type Warehouse } from '@/lib/stock';

export type BookingProduct = { '@id': string; name: string; sku?: string | null; unit?: string | null };

/**
 * Books one receipt, return, correction or transfer. Opened from the stock
 * list (article picked here) or from an article (article fixed).
 */
export function StockBookingDialog({
  kind,
  product: fixedProduct,
  warehouses,
  onClose,
  onBooked,
}: {
  kind: BookingKind;
  product?: BookingProduct;
  warehouses: Warehouse[];
  onClose: () => void;
  onBooked: (result: { movements: StockMovement[]; stockQty: string }) => void;
}) {
  const { t } = useTranslation();
  const active = warehouses.filter((w) => w.active);
  const fallback = active.find((w) => w.isDefault) ?? active[0];
  const [product, setProduct] = useState<BookingProduct | undefined>(fixedProduct);
  const [warehouse, setWarehouse] = useState(fallback?.['@id'] ?? '');
  const [to, setTo] = useState(active.find((w) => w['@id'] !== fallback?.['@id'])?.['@id'] ?? '');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [bookedOn, setBookedOn] = useState('');
  const [saving, setSaving] = useState(false);

  const qty = parseQuantity(quantity);
  const signed = kind === 'adjustment';
  const blocker = !product
    ? t('stock.need_product')
    : qty === null || Number(qty) === 0
      ? t('stock.need_quantity')
      : !signed && Number(qty) < 0
        ? t('stock.need_positive')
        : kind === 'transfer' && (!to || to === warehouse)
          ? t('stock.need_two_warehouses')
          : null;

  const save = async () => {
    if (!product || qty === null) return;
    setSaving(true);
    try {
      const result = await bookStock({
        kind,
        product: product['@id'],
        quantity: qty,
        warehouse,
        from: warehouse,
        to,
        note,
        bookedOn,
      });
      toast.success(t('stock.booked'));
      onBooked(result);
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('stock.book_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(`stock.kind_${kind}`)}</DialogTitle>
          <DialogDescription>{t(`stock.kind_${kind}_hint`)}</DialogDescription>
        </DialogHeader>
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5 sm:col-span-2">
            <Label>{t('stock.article')}</Label>
            {fixedProduct ? (
              <p className="text-sm">{fixedProduct.name}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <ProductPicker label={product ? t('stock.change_article') : t('stock.choose_article')} onPick={(p) => setProduct({ '@id': p['@id'], name: p.name, sku: p.sku, unit: p.unit })} />
                {product ? (
                  <span className="text-sm">
                    {product.name}
                    {product.sku ? <span className="ml-2 font-mono text-xs text-muted-foreground">{product.sku}</span> : null}
                  </span>
                ) : null}
              </div>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sb-warehouse">{kind === 'transfer' ? t('stock.from') : t('stock.warehouse')}</Label>
            <Select value={warehouse} onValueChange={setWarehouse}>
              <SelectTrigger id="sb-warehouse" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {active.map((w) => (
                  <SelectItem key={w['@id']} value={w['@id']}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {kind === 'transfer' ? (
            <div className="grid gap-1.5">
              <Label htmlFor="sb-to">{t('stock.to')}</Label>
              <Select value={to} onValueChange={setTo}>
                <SelectTrigger id="sb-to" className="w-full">
                  <SelectValue placeholder={t('stock.choose_warehouse')} />
                </SelectTrigger>
                <SelectContent>
                  {active
                    .filter((w) => w['@id'] !== warehouse)
                    .map((w) => (
                      <SelectItem key={w['@id']} value={w['@id']}>
                        {w.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="sb-qty">
              {signed ? t('stock.quantity_signed') : t('stock.quantity')}
              {product?.unit ? <span className="ml-1 text-muted-foreground">({t(`unit.${product.unit}`, { defaultValue: product.unit })})</span> : null}
            </Label>
            <Input id="sb-qty" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder={signed ? '-2' : '10'} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sb-day">{t('stock.booked_on')}</Label>
            <Input id="sb-day" type="date" value={bookedOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setBookedOn(e.target.value)} />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="sb-note">{t('stock.note')}</Label>
            <Input id="sb-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t(`stock.note_placeholder_${kind}`)} />
          </div>
        </div>
        <DialogFooter className="items-center">
          {blocker ? <span className="mr-auto text-sm text-muted-foreground">{blocker}</span> : null}
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={save} disabled={saving || blocker !== null} title={blocker ?? undefined}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('stock.book')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
