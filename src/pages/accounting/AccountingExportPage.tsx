import { useTranslation } from 'react-i18next';
import { Download, FileSpreadsheet, Loader2, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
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
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  CHART_DEFAULTS,
  createExport,
  DEFAULT_SETTINGS,
  deleteExport,
  downloadExport,
  fetchExportPreview,
  fetchExports,
  fetchExportSettings,
  lastMonth,
  saveExportSettings,
  type AccountingExportRow,
  type AccountingExportSettings,
  type ExportPreview,
} from '@/lib/accountingExport';
import { apiErrorText, useTaxCodes } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { useCapability } from '@/lib/sales';

/**
 * Buchhaltungsexport (E4d): hand posted documents and payments to the tax
 * consultant as a DATEV booking batch with document images — preview what a
 * period holds and what is missing, export, download, and the settings the
 * batch needs.
 */
export function AccountingExportPage() {
  const { t } = useTranslation();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('accounting_export');
  const { allowed, isLoading: rightsLoading } = useCapability('accounting.export');
  const ready = on && allowed;

  const [period, setPeriod] = useState(lastMonth);
  const [preview, setPreview] = useState<ExportPreview | null>(null);
  const [exports, setExports] = useState<AccountingExportRow[] | null>(null);
  const [settings, setSettings] = useState<AccountingExportSettings | null>(null);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState<AccountingExportRow | null>(null);

  useEffect(() => {
    document.title = `${t('accounting.title')} · Worktide`;
  }, [t]);

  const loadPreview = useCallback(async (from: string, to: string) => {
    setPreview(null);
    if (!from || !to) return;
    setPreview(await fetchExportPreview(from, to));
  }, []);

  const loadAll = useCallback(async () => {
    const [list, s] = await Promise.all([fetchExports(), fetchExportSettings()]);
    setExports(list);
    setSettings(s ?? DEFAULT_SETTINGS);
  }, []);

  useEffect(() => {
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; setState runs after the API await, not synchronously in the effect body
    loadAll().catch((err) => toast.error(apiErrorText(err) ?? t('accounting.load_failed')));
  }, [ready, loadAll, t]);

  useEffect(() => {
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the preview follows the period; cleared first so stale counts never show
    loadPreview(period.from, period.to).catch((err) => toast.error(apiErrorText(err) ?? t('accounting.load_failed')));
  }, [ready, period, loadPreview, t]);

  if (!modulesLoading && !on) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {t('accounting.no_module')}{' '}
          <Link to="/modules" className="text-primary underline underline-offset-2">
            {t('erp_settings.to_modules')}
          </Link>
        </CardContent>
      </Card>
    );
  }
  if (!rightsLoading && !allowed) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">{t('accounting.no_right')}</CardContent>
      </Card>
    );
  }

  const runExport = async () => {
    setExporting(true);
    try {
      const row = await createExport(period.from, period.to);
      toast.success(t('accounting.exported', { count: row.rowCount }));
      await downloadExport(row);
      await Promise.all([loadAll(), loadPreview(period.from, period.to)]);
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('accounting.export_failed'));
    } finally {
      setExporting(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await deleteExport(deleting.id);
      toast.success(t('accounting.deleted'));
      await Promise.all([loadAll(), loadPreview(period.from, period.to)]);
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('accounting.delete_failed'));
    } finally {
      setDeleting(null);
    }
  };

  // undefined = export possible; otherwise the reason the button is disabled ('' while loading).
  const exportReason =
    preview === null ? '' : preview.problems.length > 0 ? t('accounting.fix_problems') : !preview.ready ? t('accounting.nothing') : undefined;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-2xl">
          <FileSpreadsheet className="size-6 text-muted-foreground" />
          {t('accounting.title')}
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('accounting.intro')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('accounting.export_title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="acc-from">{t('accounting.from')}</Label>
              <Input id="acc-from" type="date" value={period.from} onChange={(e) => setPeriod((p) => ({ ...p, from: e.target.value }))} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="acc-to">{t('accounting.to')}</Label>
              <Input id="acc-to" type="date" value={period.to} onChange={(e) => setPeriod((p) => ({ ...p, to: e.target.value }))} />
            </div>
            <Button onClick={runExport} disabled={exportReason !== undefined || exporting} title={exportReason || undefined}>
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
              {t('accounting.export_button')}
            </Button>
          </div>
          {preview === null ? (
            <Skeleton className="h-10" />
          ) : (
            <div className="space-y-2 text-sm">
              {preview.documents + preview.payments > 0 ? (
                <p>{t('accounting.preview', { documents: preview.documents, payments: preview.payments, rows: preview.rows })}</p>
              ) : (
                <p className="text-muted-foreground">{t('accounting.nothing')}</p>
              )}
              {preview.problems.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5 text-destructive">
                  {preview.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              ) : null}
              {preview.notes.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                  {preview.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('accounting.history_title')}</CardTitle>
        </CardHeader>
        {exports === null ? (
          <CardContent>
            <Skeleton className="h-16" />
          </CardContent>
        ) : exports.length === 0 ? (
          <CardContent className="text-sm text-muted-foreground">{t('accounting.no_exports')}</CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('accounting.col_period')}</TableHead>
                <TableHead className="text-right">{t('accounting.col_documents')}</TableHead>
                <TableHead className="text-right">{t('accounting.col_payments')}</TableHead>
                <TableHead className="text-right">{t('accounting.col_rows')}</TableHead>
                <TableHead>{t('accounting.col_created')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {exports.map((e, i) => (
                <TableRow key={e.id}>
                  <TableCell>
                    {formatDate(e.periodFrom)} – {formatDate(e.periodTo)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{e.documentCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.paymentCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.rowCount}</TableCell>
                  <TableCell>
                    {formatDate(e.createdAt)}
                    {e.createdByName ? <span className="text-muted-foreground"> · {e.createdByName}</span> : null}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      onClick={() => downloadExport(e).catch((err) => toast.error(apiErrorText(err) ?? t('accounting.load_failed')))}
                      aria-label={t('accounting.download', { file: e.fileName })}
                    >
                      <Download className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      disabled={i !== 0}
                      title={i !== 0 ? t('accounting.delete_newest_only') : undefined}
                      onClick={() => setDeleting(e)}
                      aria-label={t('accounting.delete', { file: e.fileName })}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {settings === null ? (
        <Skeleton className="h-64" />
      ) : (
        <SettingsCard
          key={settings['@id'] ?? 'new'}
          initial={settings}
          onSaved={(s) => {
            setSettings(s);
            loadPreview(period.from, period.to).catch(() => undefined);
          }}
        />
      )}

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('accounting.delete_title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('accounting.delete_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={remove}>{t('accounting.delete_confirm')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

function SettingsCard({ initial, onSaved }: { initial: AccountingExportSettings; onSaved: (s: AccountingExportSettings) => void }) {
  const { t, i18n } = useTranslation();
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const taxCodes = useTaxCodes(true).rows.filter((c) => c.country === 'DE' && c.active);
  const set = (patch: Partial<AccountingExportSettings>) => setForm((f) => ({ ...f, ...patch }));
  const number = (v: string): number | null => (v.trim() === '' ? null : Number(v));

  const applyChart = () => {
    const d = CHART_DEFAULTS[form.chart];
    set({ bankAccount: d.bank, cashAccount: d.cash, revenueAccounts: { ...form.revenueAccounts, ...d.revenue }, accountLength: 4 });
  };

  const save = async () => {
    setSaving(true);
    try {
      const saved = await saveExportSettings(form);
      toast.success(t('accounting.settings_saved'));
      onSaved(saved);
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('accounting.settings_failed'));
    } finally {
      setSaving(false);
    }
  };

  const month = (m: number) => new Date(2000, m - 1, 1).toLocaleString(i18n.language, { month: 'long' });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('accounting.settings_title')}</CardTitle>
        <CardDescription>{t('accounting.settings_intro')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field id="acc-consultant" label={t('accounting.consultant')}>
            <Input id="acc-consultant" inputMode="numeric" value={form.consultantNumber ?? ''} onChange={(e) => set({ consultantNumber: number(e.target.value) })} />
          </Field>
          <Field id="acc-client" label={t('accounting.client')}>
            <Input id="acc-client" inputMode="numeric" value={form.clientNumber ?? ''} onChange={(e) => set({ clientNumber: number(e.target.value) })} />
          </Field>
          <Field id="acc-chart" label={t('accounting.chart')}>
            <Select value={form.chart} onValueChange={(v) => set({ chart: v as AccountingExportSettings['chart'] })}>
              <SelectTrigger id="acc-chart">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="skr03">SKR 03</SelectItem>
                <SelectItem value="skr04">SKR 04</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field id="acc-fy" label={t('accounting.fiscal_year_start')}>
            <Select value={String(form.fiscalYearStartMonth)} onValueChange={(v) => set({ fiscalYearStartMonth: Number(v) })}>
              <SelectTrigger id="acc-fy">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MONTHS.map((m) => (
                  <SelectItem key={m} value={String(m)}>
                    {month(m)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id="acc-length" label={t('accounting.account_length')}>
            <Input id="acc-length" inputMode="numeric" value={form.accountLength} onChange={(e) => set({ accountLength: Number(e.target.value) || 4 })} />
          </Field>
          <Field id="acc-bank" label={t('accounting.bank_account')}>
            <Input id="acc-bank" inputMode="numeric" value={form.bankAccount} onChange={(e) => set({ bankAccount: e.target.value })} />
          </Field>
          <Field id="acc-cash" label={t('accounting.cash_account')}>
            <Input id="acc-cash" inputMode="numeric" value={form.cashAccount} onChange={(e) => set({ cashAccount: e.target.value })} />
          </Field>
          <Field id="acc-debtor" label={t('accounting.collective_debtor')}>
            <Input id="acc-debtor" inputMode="numeric" value={form.collectiveDebtor} onChange={(e) => set({ collectiveDebtor: e.target.value })} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-6">
          <div className="flex items-center gap-2">
            <Switch id="acc-from-number" checked={form.debtorFromCustomerNumber} onCheckedChange={(v) => set({ debtorFromCustomerNumber: v })} />
            <Label htmlFor="acc-from-number">{t('accounting.debtor_from_number')}</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="acc-lock" checked={form.lockBookings} onCheckedChange={(v) => set({ lockBookings: v })} />
            <Label htmlFor="acc-lock">{t('accounting.lock')}</Label>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">{t('accounting.revenue_accounts')}</h3>
            <Button variant="outline" size="sm" onClick={applyChart}>
              {t('accounting.apply_chart', { chart: form.chart === 'skr04' ? 'SKR 04' : 'SKR 03' })}
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {taxCodes.map((c) => (
              <div key={c.code} className="flex items-center gap-2">
                <Label htmlFor={`acc-rev-${c.code}`} className="flex-1 font-normal">
                  <span className="font-mono text-xs">{c.code}</span> {c.name}
                </Label>
                <Input
                  id={`acc-rev-${c.code}`}
                  className="w-24 font-mono"
                  inputMode="numeric"
                  value={form.revenueAccounts[c.code] ?? ''}
                  onChange={(e) => set({ revenueAccounts: { ...form.revenueAccounts, [c.code]: e.target.value } })}
                />
              </div>
            ))}
          </div>
        </div>

        <Button onClick={save} disabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          {t('action.save')}
        </Button>
      </CardContent>
    </Card>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
