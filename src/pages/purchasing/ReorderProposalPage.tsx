import { useTranslation } from 'react-i18next';
import { ArrowLeft, Loader2, ShoppingCart } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiErrorText } from '@/lib/erpSettings';
import { useWorkspaceModules } from '@/lib/modules';
import { createReorderOrders, fetchReorderProposal, type ReorderGroup, type ReorderLine } from '@/lib/purchasing';
import { useCapability } from '@/lib/sales';
import { formatQuantity, parseQuantity } from '@/lib/stock';

type Pick = { checked: boolean; quantity: string };

/**
 * Bestellvorschlag (E6c): articles whose available stock plus what is on
 * order fell below their reorder point, grouped by supplier. Chosen lines
 * become purchase order drafts, one per supplier.
 */
export function ReorderProposalPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('purchasing') && isEnabled('inventory');
  const { allowed: canCreate, isLoading: rightsLoading } = useCapability('purchasing.create');
  const [groups, setGroups] = useState<ReorderGroup[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = `${t('reorder.title')} · Worktide`;
  }, [t]);

  const load = useCallback(() => {
    fetchReorderProposal()
      .then((g) => {
        setGroups(g);
        setFailed(null);
        // Everything with a supplier is chosen at the proposed quantity.
        setPicks(Object.fromEntries(g.flatMap((gr) => gr.lines.map((l) => [l.id, { checked: gr.supplier !== null, quantity: formatQuantity(l.quantity) }]))));
      })
      .catch((e) => setFailed(apiErrorText(e) ?? t('reorder.load_failed')));
  }, [t]);
  useEffect(() => {
    if (on && canCreate) load();
  }, [on, canCreate, load]);

  const chosen = useMemo(
    () => (groups ?? []).flatMap((g) => (g.supplier ? g.lines.filter((l) => picks[l.id]?.checked) : [])),
    [groups, picks],
  );
  const invalid = chosen.find((l) => {
    const q = parseQuantity(picks[l.id]?.quantity ?? '');
    return q === null || Number(q) <= 0;
  });
  const supplierCount = new Set((groups ?? []).filter((g) => g.supplier && g.lines.some((l) => picks[l.id]?.checked)).map((g) => g.supplier!.id)).size;

  if (!modulesLoading && !on) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {t('reorder.no_module')}{' '}
          <Link to="/modules" className="text-primary underline underline-offset-2">
            {t('erp_settings.to_modules')}
          </Link>
        </CardContent>
      </Card>
    );
  }
  if (!rightsLoading && !canCreate) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">{t('purchase.no_create_right')}</CardContent>
      </Card>
    );
  }

  const create = async () => {
    setBusy(true);
    try {
      const orders = await createReorderOrders(chosen.map((l) => ({ product: l.product, quantity: parseQuantity(picks[l.id].quantity) ?? '0' })));
      toast.success(t('reorder.created', { count: orders.length }));
      if (orders.length === 1) navigate(`/purchase-orders/${orders[0].id}`);
      else navigate('/purchase-orders');
    } catch (e) {
      toast.error(apiErrorText(e) ?? t('reorder.create_failed'));
      setBusy(false);
    }
  };

  const createReason = chosen.length === 0 ? t('reorder.choose') : invalid ? t('reorder.invalid_quantity', { name: invalid.name }) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link to="/purchase-orders" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
            <ArrowLeft className="size-4" />
            {t('purchase.title')}
          </Link>
          <h2 className="flex items-center gap-2 text-2xl">
            <ShoppingCart className="size-6 text-muted-foreground" />
            {t('reorder.title')}
          </h2>
          <p className="max-w-3xl text-sm text-muted-foreground">{t('reorder.intro')}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Button disabled={createReason !== undefined || busy} onClick={() => void create()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ShoppingCart className="size-4" />}
            {t('reorder.create', { count: supplierCount })}
          </Button>
          {createReason && groups?.length ? <span className="text-xs text-muted-foreground">{createReason}</span> : null}
        </div>
      </div>

      {failed ? <p className="text-sm text-destructive">{failed}</p> : null}
      {groups === null && !failed ? <Skeleton className="h-40 w-full" /> : null}
      {groups !== null && groups.length === 0 ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">{t('reorder.empty')}</CardContent>
        </Card>
      ) : null}

      {(groups ?? []).map((g) => (
        <Card key={g.supplier?.id ?? 'none'}>
          <CardHeader>
            <CardTitle className="text-base">
              {g.supplier ? g.supplier.name : t('reorder.no_supplier_group')}
            </CardTitle>
            {!g.supplier ? <p className="text-sm text-muted-foreground">{t('reorder.no_supplier_hint')}</p> : null}
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>{t('reorder.article')}</TableHead>
                  <TableHead className="text-right">{t('stock.available')}</TableHead>
                  <TableHead className="text-right">{t('stock.on_order')}</TableHead>
                  <TableHead className="text-right">{t('purchasing.reorder_point')}</TableHead>
                  <TableHead className="w-36 text-right">{t('reorder.quantity')}</TableHead>
                  <TableHead className="text-right">{t('purchasing.price')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {g.lines.map((l) => (
                  <ProposalRow
                    key={l.id}
                    line={l}
                    orderable={g.supplier !== null}
                    pick={picks[l.id] ?? { checked: false, quantity: '' }}
                    onChange={(p) => setPicks((all) => ({ ...all, [l.id]: p }))}
                  />
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ProposalRow({ line, orderable, pick, onChange }: { line: ReorderLine; orderable: boolean; pick: Pick; onChange: (p: Pick) => void }) {
  const { t } = useTranslation();
  const sp = line.supplierProduct;
  const rules = [
    line.reorderQuantity ? t('reorder.rule_quantity', { qty: formatQuantity(line.reorderQuantity) }) : null,
    sp?.minOrderQuantity ? t('reorder.rule_min', { qty: formatQuantity(sp.minOrderQuantity) }) : null,
    sp?.packSize ? t('reorder.rule_pack', { qty: formatQuantity(sp.packSize) }) : null,
  ].filter(Boolean);

  return (
    <TableRow>
      <TableCell>
        <Checkbox
          checked={pick.checked}
          disabled={!orderable}
          aria-label={t('reorder.choose_article', { name: line.name })}
          onCheckedChange={(v) => onChange({ ...pick, checked: v === true })}
        />
      </TableCell>
      <TableCell>
        <Link to={`/produkte/${line.id}`} className="text-primary hover:underline">
          {line.name}
        </Link>
        {line.sku ? <span className="ml-2 font-mono text-xs text-muted-foreground">{line.sku}</span> : null}
        {sp?.supplierSku ? <div className="text-xs text-muted-foreground">{t('reorder.supplier_sku', { sku: sp.supplierSku })}</div> : null}
        {!orderable ? (
          <Badge variant="outline" className="mt-1">
            {t('reorder.no_supplier')}
          </Badge>
        ) : null}
      </TableCell>
      <TableCell className={`text-right tabular-nums ${Number(line.available) < 0 ? 'text-destructive' : ''}`}>{formatQuantity(line.available)}</TableCell>
      <TableCell className="text-right tabular-nums">{Number(line.onOrder) === 0 ? '–' : formatQuantity(line.onOrder)}</TableCell>
      <TableCell className="text-right tabular-nums">{formatQuantity(line.reorderPoint)}</TableCell>
      <TableCell className="text-right">
        <Input
          className="ml-auto w-28 text-right"
          inputMode="decimal"
          disabled={!orderable || !pick.checked}
          aria-label={t('reorder.quantity_for', { name: line.name })}
          value={pick.quantity}
          onChange={(e) => onChange({ ...pick, quantity: e.target.value })}
        />
        {rules.length ? <div className="mt-1 text-xs text-muted-foreground">{rules.join(' · ')}</div> : null}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {sp?.purchasePriceNet ? `${formatQuantity(sp.purchasePriceNet)} ${sp.currency}` : '–'}
      </TableCell>
    </TableRow>
  );
}
