import { useTranslation } from 'react-i18next';
import { AlertTriangle, Eye, Loader2, ReceiptText, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  executeBillingRun,
  hoursLabel,
  previewBillingRun,
  previousMonth,
  rollbackBillingRun,
  ROUNDING_OPTIONS,
  type BillingDetail,
  type BillingPreview,
  type BillingPreviewCustomer,
  type BillingRun,
  type BillingRunResult,
} from '@/lib/billing';
import { apiErrorText, useWorkspaceList } from '@/lib/erpSettings';
import { formatDate, formatDateTime, intlLocale } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { formatMoney } from '@/lib/money';
import { useCapability } from '@/lib/sales';

/**
 * Abrechnungslauf (module billing_services): choose a period, look at the
 * preview per customer, draft the invoices for the ticked customers. The
 * drafts are checked and posted in Belege; a run is rolled back as a whole
 * below, as long as its invoices are drafts.
 */
export function BillingRunsPage() {
  const { t } = useTranslation();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('billing_services');
  const { allowed: canRun, isLoading: rightsLoading } = useCapability('billing_run.execute');
  const initial = previousMonth();
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [rounding, setRounding] = useState(0);
  const [detail, setDetail] = useState<BillingDetail>('grouped');
  const [preview, setPreview] = useState<BillingPreview | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<'preview' | 'run' | null>(null);
  const [result, setResult] = useState<BillingRunResult | null>(null);
  const runs = useWorkspaceList<BillingRun & { '@type': string }>('billing_runs', on && canRun);

  useEffect(() => {
    document.title = `${t('billing.runs_title')} · Worktide`;
  }, [t]);

  if (!modulesLoading && !on) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {t('billing.no_module')}{' '}
          <Link to="/modules" className="text-primary underline underline-offset-2">
            {t('erp_settings.to_modules')}
          </Link>
        </CardContent>
      </Card>
    );
  }

  const periodInvalid = !from || !to || from > to;
  const input = { from, to, roundingMinutes: rounding, detail };

  const loadPreview = async () => {
    setLoading('preview');
    setResult(null);
    try {
      const p = await previewBillingRun(input);
      setPreview(p);
      setPicked(new Set(p.customers.filter((c) => c.billable).map((c) => c.customer.id)));
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('billing.preview_failed'));
    } finally {
      setLoading(null);
    }
  };

  const run = async () => {
    setLoading('run');
    try {
      const r = await executeBillingRun({ ...input, customers: [...picked] });
      setResult(r);
      setPreview(null);
      toast.success(t('billing.run_done', { count: r.documents.length }));
      runs.refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('billing.run_failed'));
    } finally {
      setLoading(null);
    }
  };

  // Changing the period or options makes the preview stale.
  const change = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setPreview(null);
  };

  const billable = preview?.customers.filter((c) => c.billable) ?? [];
  const pickedBills = billable.filter((c) => picked.has(c.customer.id));
  const runBlocked = !canRun ? t('billing.no_run_right') : pickedBills.length === 0 ? t('billing.pick_customer') : null;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-2xl">
          <ReceiptText className="size-6 text-muted-foreground" />
          {t('billing.runs_title')}
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('billing.runs_intro')}</p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <div className="space-y-1">
            <Label htmlFor="run-from">{t('billing.from')}</Label>
            <Input id="run-from" type="date" value={from} onChange={(e) => change(setFrom)(e.target.value)} className="w-40" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="run-to">{t('billing.to')}</Label>
            <Input id="run-to" type="date" value={to} onChange={(e) => change(setTo)(e.target.value)} className="w-40" aria-invalid={periodInvalid ? true : undefined} />
          </div>
          <div className="space-y-1">
            <Label>{t('billing.rounding')}</Label>
            <Select value={String(rounding)} onValueChange={(v) => change(setRounding)(Number(v))}>
              <SelectTrigger className="w-44" aria-label={t('billing.rounding')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROUNDING_OPTIONS.map((m) => (
                  <SelectItem key={m} value={String(m)}>
                    {m === 0 ? t('billing.rounding_none') : t('billing.rounding_minutes', { count: m })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t('billing.detail')}</Label>
            <Select value={detail} onValueChange={(v) => change(setDetail)(v as BillingDetail)}>
              <SelectTrigger className="w-56" aria-label={t('billing.detail')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="grouped">{t('billing.detail_grouped')}</SelectItem>
                <SelectItem value="entries">{t('billing.detail_entries')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button
            onClick={() => void loadPreview()}
            disabled={!canRun || periodInvalid || loading !== null}
            title={!canRun && !rightsLoading ? t('billing.no_run_right') : periodInvalid ? t('billing.period_invalid') : undefined}
          >
            {loading === 'preview' ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
            {t('billing.preview')}
          </Button>
          {!canRun && !rightsLoading ? <p className="w-full text-xs text-muted-foreground">{t('billing.no_run_right')}</p> : null}
        </CardContent>
      </Card>

      {result ? <RunResult result={result} /> : null}

      {preview ? (
        <>
          {preview.unassigned.count > 0 ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <AlertTriangle className="size-4 text-amber-500" />
              {t('billing.unassigned', { count: preview.unassigned.count, hours: hoursLabel(preview.unassigned.minutes, intlLocale()) })}
            </p>
          ) : null}
          {preview.customers.length === 0 ? (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">{t('billing.nothing')}</CardContent>
            </Card>
          ) : (
            preview.customers.map((bill) => (
              <CustomerPreview
                key={bill.customer.id}
                bill={bill}
                picked={picked.has(bill.customer.id)}
                onPick={(v) =>
                  setPicked((s) => {
                    const next = new Set(s);
                    if (v) next.add(bill.customer.id);
                    else next.delete(bill.customer.id);
                    return next;
                  })
                }
              />
            ))
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {runBlocked ? <span className="text-xs text-muted-foreground">{runBlocked}</span> : null}
            <Button onClick={() => void run()} disabled={runBlocked !== null || loading !== null}>
              {loading === 'run' ? <Loader2 className="size-4 animate-spin" /> : <ReceiptText className="size-4" />}
              {t('billing.run', { count: pickedBills.length })}
            </Button>
          </div>
        </>
      ) : null}

      <RunHistory runs={runs.rows as unknown as BillingRun[]} isLoading={runs.isLoading} canRun={canRun} onChanged={runs.refresh} />
    </div>
  );
}

function CustomerPreview({ bill, picked, onPick }: { bill: BillingPreviewCustomer; picked: boolean; onPick: (v: boolean) => void }) {
  const { t } = useTranslation();
  const locale = intlLocale();
  const id = `pick-${bill.customer.id}`;
  return (
    <Card className={bill.billable ? undefined : 'opacity-80'}>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
        <div className="flex items-start gap-3">
          <Checkbox
            id={id}
            checked={picked && bill.billable}
            disabled={!bill.billable}
            onCheckedChange={(v) => onPick(v === true)}
            aria-label={t('billing.pick', { name: bill.customer.name })}
            className="mt-1"
          />
          <div className="space-y-1">
            <CardTitle className="text-base">
              <label htmlFor={id}>{bill.customer.name}</label>
            </CardTitle>
            <CardDescription>
              {[
                bill.minutes > 0 ? t('billing.hours', { hours: hoursLabel(bill.minutes, locale), count: bill.timeEntryCount }) : null,
                bill.taxCode ? bill.taxCode.name : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </CardDescription>
          </div>
        </div>
        <div className="text-right">
          <div className="text-lg font-medium tabular-nums">{formatMoney(bill.netMinor, bill.currency)}</div>
          <div className="text-xs text-muted-foreground">{t('billing.net')}</div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {bill.warnings.length > 0 ? (
          <ul className="space-y-1">
            {bill.warnings.map((w) => (
              <li key={w.code} className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {t(`billing.warning.${w.code}`, { count: w.count, hours: hoursLabel(w.minutes, locale), currency: bill.currency })}
              </li>
            ))}
          </ul>
        ) : null}
        {bill.lines.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('billing.col_line')}</TableHead>
                <TableHead className="w-28 text-right">{t('billing.col_quantity')}</TableHead>
                <TableHead className="w-32 text-right">{t('billing.col_unit_price')}</TableHead>
                <TableHead className="w-32 text-right">{t('billing.col_net')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bill.lines.map((l, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <div>{l.name}</div>
                    {l.description ? <div className="whitespace-pre-line text-xs text-muted-foreground">{l.description}</div> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {l.kind === 'time'
                      ? t('billing.quantity_hours', { hours: Number(l.quantity).toLocaleString(locale, { maximumFractionDigits: 4 }) })
                      : Number(l.quantity).toLocaleString(locale)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(l.unitPriceMinor, bill.currency)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(l.netMinor, bill.currency)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </CardContent>
    </Card>
  );
}

function RunResult({ result }: { result: BillingRunResult }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('billing.run_done', { count: result.documents.length })}</CardTitle>
        <CardDescription>{t('billing.run_done_hint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-1 text-sm">
          {result.documents.map((d) => (
            <li key={d.id} className="flex justify-between gap-4">
              <Link to={`/sales-documents/${d.id}`} className="text-primary underline underline-offset-2">
                {d.customerName}
              </Link>
              <span className="tabular-nums">{formatMoney(d.netMinor, d.currency)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function RunHistory({ runs, isLoading, canRun, onChanged }: { runs: BillingRun[]; isLoading: boolean; canRun: boolean; onChanged: () => void }) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState<BillingRun | null>(null);
  const [busy, setBusy] = useState(false);
  const sorted = [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const rollback = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      const r = await rollbackBillingRun(confirm.id);
      toast.success(r.kept > 0 ? t('billing.rolled_back_kept', { deleted: r.deleted, kept: r.kept }) : t('billing.rolled_back', { count: r.deleted }));
      onChanged();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('billing.rollback_failed'));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  if (!canRun) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('billing.history')}</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : sorted.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('billing.history_empty')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('billing.col_period')}</TableHead>
                <TableHead>{t('billing.col_created')}</TableHead>
                <TableHead className="text-right">{t('billing.col_documents')}</TableHead>
                <TableHead className="text-right">{t('billing.col_entries')}</TableHead>
                <TableHead className="w-44" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    {formatDate(r.periodFrom)} – {formatDate(r.periodTo)}
                  </TableCell>
                  <TableCell>
                    {formatDateTime(r.createdAt)}
                    {r.createdByName ? <span className="text-muted-foreground"> · {r.createdByName}</span> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.documentCount}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.timeEntryCount}
                    {r.subscriptionLineCount > 0 ? <span className="text-muted-foreground"> + {t('billing.subscription_lines', { count: r.subscriptionLineCount })}</span> : null}
                  </TableCell>
                  <TableCell className="text-right">
                    {r.rolledBackAt ? (
                      <Badge variant="secondary" title={r.rolledBackByName ?? undefined}>
                        {t('billing.rolled_back_badge', { date: formatDate(r.rolledBackAt) })}
                      </Badge>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => setConfirm(r)}>
                        <Undo2 className="size-4" />
                        {t('billing.rollback')}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('billing.rollback_title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('billing.rollback_text', { count: confirm?.documentCount ?? 0 })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void rollback()} disabled={busy}>
              {t('billing.rollback')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
