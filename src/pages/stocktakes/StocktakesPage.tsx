import { useTranslation } from 'react-i18next';
import { ArrowLeft, ClipboardList, Loader2, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiErrorText } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { useCapability } from '@/lib/sales';
import { fetchWarehouses, type Warehouse } from '@/lib/stock';
import { fetchStocktakes, startStocktake, type Stocktake } from '@/lib/stocktake';

/** /stocktakes — counts per warehouse, open ones first to continue. */
export function StocktakesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('inventory');
  const { allowed: canAdjust, isLoading: rightsLoading } = useCapability('inventory.adjust');
  const [rows, setRows] = useState<Stocktake[] | null>(null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    if (!on) return;
    fetchStocktakes().then(setRows).catch(() => setRows([]));
    fetchWarehouses().then((w) => setWarehouses(w.filter((x) => x.active))).catch(() => setWarehouses([]));
  }, [on]);
  useEffect(load, [load]);

  if (!modulesLoading && !on) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">{t('stock.no_module')}</CardContent>
      </Card>
    );
  }

  const openWarehouses = new Set((rows ?? []).filter((r) => r.status === 'draft').map((r) => r.warehouse));
  const startable = warehouses.filter((w) => !openWarehouses.has(w['@id']));
  const blocker = rightsLoading ? undefined : !canAdjust ? t('stocktake.no_right_start') : warehouses.length > 0 && startable.length === 0 ? t('stocktake.all_open') : undefined;

  return (
    <div className="space-y-4">
      <Link to="/stock" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        {t('stock.title')}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl">
            <ClipboardList className="size-6 text-muted-foreground" />
            {t('stocktake.title')}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('stocktake.intro')}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Button disabled={blocker !== undefined || rightsLoading} onClick={() => setOpen(true)}>
            <Plus className="size-4" />
            {t('stocktake.start')}
          </Button>
          {blocker ? <p className="text-xs text-muted-foreground">{blocker}</p> : null}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {rows === null ? (
            <Skeleton className="m-6 h-24" />
          ) : rows.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">{t('stocktake.empty')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('stock.warehouse')}</TableHead>
                  <TableHead>{t('stocktake.status')}</TableHead>
                  <TableHead>{t('stocktake.progress')}</TableHead>
                  <TableHead>{t('stocktake.started')}</TableHead>
                  <TableHead>{t('stocktake.counted_on')}</TableHead>
                  <TableHead>{t('stock.note')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link to={`/stocktakes/${r.id}`} className="text-primary hover:underline">
                        {r.warehouseName}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.status === 'draft' ? 'default' : 'secondary'}>{t(`stocktake.status_${r.status}`)}</Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">{t('stocktake.counted_of', { counted: r.counted, lines: r.lines })}</TableCell>
                    <TableCell>
                      {formatDate(r.createdAt)}
                      {r.createdBy ? <span className="text-muted-foreground"> · {r.createdBy}</span> : null}
                    </TableCell>
                    <TableCell>{r.countedOn ? formatDate(r.countedOn) : '–'}</TableCell>
                    <TableCell className="max-w-xs truncate text-muted-foreground">{r.note}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <StartDialog open={open} onOpenChange={setOpen} warehouses={startable} onStarted={(s) => navigate(`/stocktakes/${s.id}`)} />
    </div>
  );
}

function StartDialog({ open, onOpenChange, warehouses, onStarted }: { open: boolean; onOpenChange: (o: boolean) => void; warehouses: Warehouse[]; onStarted: (s: Stocktake) => void }) {
  const { t } = useTranslation();
  const [warehouse, setWarehouse] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const chosen = warehouse || (warehouses.length === 1 ? warehouses[0]['@id'] : '');

  const start = async () => {
    setBusy(true);
    try {
      const s = await startStocktake(chosen, note.trim());
      toast.success(t('stocktake.started_toast', { count: s.lines }));
      onStarted(s);
    } catch (e) {
      toast.error(apiErrorText(e) ?? t('stocktake.start_failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('stocktake.start')}</DialogTitle>
          <DialogDescription>{t('stocktake.start_hint')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>{t('stock.warehouse')}</Label>
            <Select value={chosen} onValueChange={setWarehouse}>
              <SelectTrigger aria-label={t('stock.warehouse')}>
                <SelectValue placeholder={t('stock.choose_warehouse')} />
              </SelectTrigger>
              <SelectContent>
                {warehouses.map((w) => (
                  <SelectItem key={w['@id']} value={w['@id']}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="stocktake-note">{t('stock.note')}</Label>
            <Input id="stocktake-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t('stocktake.note_placeholder')} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('action.cancel')}
          </Button>
          <Button disabled={!chosen || busy} title={!chosen ? t('stock.choose_warehouse') : undefined} onClick={start}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('stocktake.start')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
