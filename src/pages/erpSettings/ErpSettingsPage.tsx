import { useTranslation } from 'react-i18next';
import { CalendarClock, Hash, Loader2, Pencil, Percent, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useWorkspaceRole } from '@/hooks/useWorkspaceRole';
import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import {
  apiErrorText,
  DOCUMENT_TYPE_ORDER,
  isZeroRated,
  paymentTermSummary,
  TAX_CATEGORIES,
  useNumberRanges,
  usePaymentTerms,
  useTaxCodes,
  type NumberRangeJsonld,
  type PaymentTermJsonld,
  type NumberRangeResetPolicy,
  type TaxCategory,
  type TaxCodeJsonld,
} from '@/lib/erpSettings';
import { intlLocale } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { CompanyProfileCard } from '@/pages/erpSettings/CompanyProfileCard';
import type { Row } from '@/lib/refine';

const MERGE_PATCH = { headers: { 'Content-Type': 'application/merge-patch+json' } };

/**
 * Settings → Belegnummern & Steuern. Number ranges and payment terms exist
 * once sales or purchasing is on, tax codes once sales is on (the API creates both when the
 * module is switched on and hides them while it is off). Only admins edit —
 * the API checks `workspace.manage_settings`; here the role only decides
 * whether the edit buttons are offered.
 */
export function ErpSettingsPage() {
  const { t } = useTranslation();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const { isAdmin } = useWorkspaceRole();
  const salesOn = isEnabled('sales');
  const rangesOn = salesOn || isEnabled('purchasing');

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl">
          <Hash className="size-6 text-muted-foreground" />
          {t('erp_settings.heading')}
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">{t('erp_settings.intro')}</p>
      </div>

      {modulesLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : !rangesOn ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            {t('erp_settings.no_module')}{' '}
            <Link to="/modules" className="text-primary underline underline-offset-2">
              {t('erp_settings.to_modules')}
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          <CompanyProfileCard canEdit={isAdmin} />
          <NumberRangesCard canEdit={isAdmin} />
          {salesOn ? <TaxCodesCard canEdit={isAdmin} /> : null}
          <PaymentTermsCard canEdit={isAdmin} />
        </>
      )}
    </div>
  );
}

// --- number ranges --------------------------------------------------------------

function NumberRangesCard({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation();
  const { rows, isLoading, refresh } = useNumberRanges(true);
  const [editing, setEditing] = useState<Row<NumberRangeJsonld> | null>(null);
  const sorted = [...rows].sort(
    (a, b) => DOCUMENT_TYPE_ORDER.indexOf(a.documentType) - DOCUMENT_TYPE_ORDER.indexOf(b.documentType),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Hash className="size-4 text-muted-foreground" />
          {t('erp_settings.ranges_title')}
        </CardTitle>
        <CardDescription>{t('erp_settings.ranges_hint')}</CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('erp_settings.col_document')}</TableHead>
                <TableHead>{t('erp_settings.col_pattern')}</TableHead>
                <TableHead>{t('erp_settings.col_reset')}</TableHead>
                <TableHead>{t('erp_settings.col_next')}</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{t(`erp_settings.doc.${r.documentType}`)}</TableCell>
                  <TableCell className="font-mono text-xs">{r.pattern}</TableCell>
                  <TableCell>{t(`erp_settings.reset.${r.resetPolicy}`)}</TableCell>
                  <TableCell className="font-mono text-xs">{r.preview ?? '—'}</TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={!canEdit}
                      title={canEdit ? t('action.edit') : t('erp_settings.admin_only')}
                      aria-label={t('action.edit')}
                      onClick={() => setEditing(r)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {editing ? (
        <NumberRangeDialog
          range={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      ) : null}
    </Card>
  );
}

function NumberRangeDialog({
  range,
  onClose,
  onSaved,
}: {
  range: Row<NumberRangeJsonld>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const [pattern, setPattern] = useState(range.pattern);
  const [resetPolicy, setResetPolicy] = useState<NumberRangeResetPolicy>(range.resetPolicy);
  const [startNumber, setStartNumber] = useState(String(range.startNumber));
  const [nextNumber, setNextNumber] = useState(String(range.nextNumber));
  const [saving, setSaving] = useState(false);
  const lowered = Number(nextNumber) < range.nextNumber;

  const save = async () => {
    setSaving(true);
    try {
      await api.patch(
        `/number_ranges/${range.id}`,
        { pattern, resetPolicy, startNumber: Number(startNumber), nextNumber: Number(nextNumber) },
        MERGE_PATCH,
      );
      toast.success(t('erp_settings.saved'));
      onSaved();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('erp_settings.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(`erp_settings.doc.${range.documentType}`)}</DialogTitle>
          <DialogDescription>{t('erp_settings.pattern_help')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="nr-pattern">{t('erp_settings.col_pattern')}</Label>
            <Input id="nr-pattern" className="font-mono" value={pattern} onChange={(e) => setPattern(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>{t('erp_settings.col_reset')}</Label>
            <Select value={resetPolicy} onValueChange={(v) => setResetPolicy(v as NumberRangeResetPolicy)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['yearly', 'monthly', 'never'] as const).map((p) => (
                  <SelectItem key={p} value={p}>
                    {t(`erp_settings.reset.${p}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="nr-start">{t('erp_settings.start_number')}</Label>
              <Input id="nr-start" type="number" min={1} value={startNumber} onChange={(e) => setStartNumber(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nr-next">{t('erp_settings.next_number')}</Label>
              <Input
                id="nr-next"
                type="number"
                min={range.nextNumber}
                value={nextNumber}
                onChange={(e) => setNextNumber(e.target.value)}
                aria-invalid={lowered}
              />
            </div>
          </div>
          {lowered ? (
            <p className="text-sm text-destructive">{t('erp_settings.next_lowered', { min: range.nextNumber })}</p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={saving || lowered} title={lowered ? t('erp_settings.next_lowered', { min: range.nextNumber }) : undefined}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('action.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- tax codes --------------------------------------------------------------------

function TaxCodesCard({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation();
  const { rows, isLoading, refresh } = useTaxCodes(true);
  const [editing, setEditing] = useState<Row<TaxCodeJsonld> | 'new' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const percent = (v: string) =>
    `${Number(v).toLocaleString(intlLocale(), { minimumFractionDigits: 0, maximumFractionDigits: 2 })} %`;

  const toggleActive = async (row: Row<TaxCodeJsonld>, active: boolean) => {
    setBusy(row.id ?? null);
    try {
      await api.patch(`/tax_codes/${row.id}`, { active }, MERGE_PATCH);
      refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('erp_settings.save_failed'));
    } finally {
      setBusy(null);
    }
  };

  // Home markets first in a fixed order, anything else the workspace added after them.
  const HOME = ['DE', 'AT', 'CH'];
  const rank = (c: string) => (HOME.includes(c) ? HOME.indexOf(c) : HOME.length);
  const countries = [...new Set(rows.map((r) => r.country))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2 text-base">
            <Percent className="size-4 text-muted-foreground" />
            {t('erp_settings.tax_title')}
          </CardTitle>
          <CardDescription>{t('erp_settings.tax_hint')}</CardDescription>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={!canEdit}
          title={canEdit ? undefined : t('erp_settings.admin_only')}
          onClick={() => setEditing('new')}
        >
          <Plus className="size-4" />
          {t('erp_settings.tax_add')}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          countries.map((country) => (
            <div key={country}>
              <h3 className="mb-1 text-sm font-medium">{t(`erp_settings.country.${country}`, { defaultValue: country })}</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-28">{t('erp_settings.col_code')}</TableHead>
                    <TableHead>{t('erp_settings.col_name')}</TableHead>
                    <TableHead className="w-48">{t('erp_settings.col_category')}</TableHead>
                    <TableHead className="w-20 text-right">{t('erp_settings.col_rate')}</TableHead>
                    <TableHead className="w-20">{t('erp_settings.col_active')}</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows
                    .filter((r) => r.country === country)
                    .map((r) => (
                      <TableRow key={r.id} className={r.active ? undefined : 'text-muted-foreground'}>
                        <TableCell className="font-mono text-xs">{r.code}</TableCell>
                        <TableCell>
                          {r.name}
                          {r.validFrom || r.validTo ? (
                            <span className="ml-2 text-xs text-muted-foreground">
                              {[r.validFrom, r.validTo].map((d) => (d ? new Date(d).toLocaleDateString(intlLocale()) : '…')).join(' – ')}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{t(`erp_settings.category.${r.category}`)}</Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{percent(r.ratePercent)}</TableCell>
                        <TableCell>
                          <Switch
                            checked={r.active}
                            disabled={!canEdit || busy !== null}
                            onCheckedChange={(v) => void toggleActive(r, v)}
                            aria-label={t('erp_settings.col_active')}
                            title={canEdit ? undefined : t('erp_settings.admin_only')}
                          />
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={!canEdit}
                            title={canEdit ? t('action.edit') : t('erp_settings.admin_only')}
                            aria-label={t('action.edit')}
                            onClick={() => setEditing(r)}
                          >
                            <Pencil className="size-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </div>
          ))
        )}
      </CardContent>
      {editing ? (
        <TaxCodeDialog
          code={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      ) : null}
    </Card>
  );
}

function TaxCodeDialog({
  code,
  onClose,
  onSaved,
}: {
  code: Row<TaxCodeJsonld> | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    code: code?.code ?? '',
    name: code?.name ?? '',
    country: code?.country ?? 'DE',
    category: (code?.category ?? 'standard') as TaxCategory,
    ratePercent: code?.ratePercent ?? '',
    validFrom: code?.validFrom?.slice(0, 10) ?? '',
    validTo: code?.validTo?.slice(0, 10) ?? '',
    accountingKey: code?.accountingKey ?? '',
  });
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const zero = isZeroRated(form.category);

  const save = async () => {
    setSaving(true);
    const body = {
      ...form,
      ratePercent: zero ? '0' : form.ratePercent.replace(',', '.'),
      validFrom: form.validFrom || null,
      validTo: form.validTo || null,
      accountingKey: form.accountingKey || null,
    };
    try {
      if (code?.id) {
        await api.patch(`/tax_codes/${code.id}`, body, MERGE_PATCH);
      } else {
        await api.post('/tax_codes', { ...body, workspace: `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}` });
      }
      toast.success(t('erp_settings.saved'));
      onSaved();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('erp_settings.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{code ? code.code : t('erp_settings.tax_add')}</DialogTitle>
          <DialogDescription>{t('erp_settings.tax_dialog_hint')}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="tc-code">{t('erp_settings.col_code')}</Label>
            <Input id="tc-code" className="font-mono" value={form.code} onChange={(e) => set({ code: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>{t('erp_settings.col_country')}</Label>
            <Select value={form.country} onValueChange={(v) => set({ country: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {['DE', 'AT', 'CH'].map((c) => (
                  <SelectItem key={c} value={c}>
                    {t(`erp_settings.country.${c}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="tc-name">{t('erp_settings.col_name')}</Label>
            <Input id="tc-name" value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>{t('erp_settings.col_category')}</Label>
            <Select value={form.category} onValueChange={(v) => set({ category: v as TaxCategory })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TAX_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {t(`erp_settings.category.${c}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tc-rate">{t('erp_settings.col_rate')}</Label>
            <Input
              id="tc-rate"
              inputMode="decimal"
              value={zero ? '0' : form.ratePercent}
              disabled={zero}
              title={zero ? t('erp_settings.rate_zero_hint') : undefined}
              onChange={(e) => set({ ratePercent: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tc-from">{t('erp_settings.valid_from')}</Label>
            <Input id="tc-from" type="date" value={form.validFrom} onChange={(e) => set({ validFrom: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tc-to">{t('erp_settings.valid_to')}</Label>
            <Input id="tc-to" type="date" value={form.validTo} onChange={(e) => set({ validTo: e.target.value })} />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="tc-key">{t('erp_settings.accounting_key')}</Label>
            <Input id="tc-key" className="w-32 font-mono" value={form.accountingKey} onChange={(e) => set({ accountingKey: e.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('action.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- payment terms ---------------------------------------------------------------

/**
 * Payment terms partners can be given. No delete (partners and documents
 * point at them, the API offers none): a term that is no longer offered is
 * switched off.
 */
function PaymentTermsCard({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation();
  const { rows, isLoading, refresh } = usePaymentTerms(true);
  const [editing, setEditing] = useState<Row<PaymentTermJsonld> | 'new' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const toggleActive = async (row: Row<PaymentTermJsonld>, active: boolean) => {
    setBusy(row.id ?? null);
    try {
      await api.patch(`/payment_terms/${row.id}`, { active }, MERGE_PATCH);
      refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('erp_settings.save_failed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="size-4 text-muted-foreground" />
            {t('payment_terms.title')}
          </CardTitle>
          <CardDescription>{t('payment_terms.hint')}</CardDescription>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={!canEdit}
          title={canEdit ? undefined : t('erp_settings.admin_only')}
          onClick={() => setEditing('new')}
        >
          <Plus className="size-4" />
          {t('payment_terms.add')}
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-40">{t('erp_settings.col_code')}</TableHead>
                <TableHead>{t('erp_settings.col_name')}</TableHead>
                <TableHead className="w-20">{t('erp_settings.col_active')}</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} className={r.active ? undefined : 'text-muted-foreground'}>
                  <TableCell className="font-mono text-xs">{r.code}</TableCell>
                  <TableCell>
                    {r.name}
                    <TermText term={r} />
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={r.active}
                      disabled={!canEdit || busy !== null}
                      onCheckedChange={(v) => void toggleActive(r, v)}
                      aria-label={t('erp_settings.col_active')}
                      title={canEdit ? undefined : t('erp_settings.admin_only')}
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={!canEdit}
                      title={canEdit ? t('action.edit') : t('erp_settings.admin_only')}
                      aria-label={t('action.edit')}
                      onClick={() => setEditing(r)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {editing ? (
        <PaymentTermDialog
          term={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      ) : null}
    </Card>
  );
}

/** What documents will print, shown only when it says more than the name. */
function TermText({ term }: { term: Row<PaymentTermJsonld> }) {
  const { t } = useTranslation();
  const text = term.printText ?? paymentTermSummary(term, t, intlLocale());
  if (text.trim().toLowerCase() === term.name.trim().toLowerCase()) {
    return null;
  }
  return <div className="text-xs text-muted-foreground">{text}</div>;
}

function PaymentTermDialog({
  term,
  onClose,
  onSaved,
}: {
  term: Row<PaymentTermJsonld> | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    code: term?.code ?? '',
    name: term?.name ?? '',
    netDays: String(term?.netDays ?? 30),
    withDiscount: term?.discountPercent != null,
    discountPercent: term?.discountPercent ?? '2',
    discountDays: String(term?.discountDays ?? 10),
    printText: term?.printText ?? '',
  });
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const toInt = (v: string) => (v.trim() === '' ? NaN : Number.parseInt(v, 10));

  const netDays = toInt(form.netDays);
  const discountDays = toInt(form.discountDays);
  // Mirrors the API rule, so the mistake shows at the field and in German.
  const formError = Number.isNaN(netDays) || netDays < 0
    ? t('payment_terms.error_net_days')
    : form.withDiscount && (Number.isNaN(discountDays) || discountDays >= netDays)
      ? t('payment_terms.error_discount_days')
      : null;

  const preview = paymentTermSummary(
    {
      netDays: toInt(form.netDays) || 0,
      discountPercent: form.withDiscount ? form.discountPercent.replace(',', '.') : null,
      discountDays: form.withDiscount ? toInt(form.discountDays) || 0 : null,
    },
    t,
    intlLocale(),
  );

  const save = async () => {
    setSaving(true);
    const body = {
      code: form.code,
      name: form.name,
      netDays: toInt(form.netDays),
      discountPercent: form.withDiscount ? form.discountPercent.replace(',', '.') : null,
      discountDays: form.withDiscount ? toInt(form.discountDays) : null,
      printText: form.printText.trim() || null,
    };
    try {
      if (term?.id) {
        await api.patch(`/payment_terms/${term.id}`, body, MERGE_PATCH);
      } else {
        await api.post('/payment_terms', { ...body, workspace: `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}` });
      }
      toast.success(t('erp_settings.saved'));
      onSaved();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('erp_settings.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{term ? term.code : t('payment_terms.add')}</DialogTitle>
          <DialogDescription>{t('payment_terms.dialog_hint')}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="pt-code">{t('erp_settings.col_code')}</Label>
            <Input id="pt-code" className="font-mono" value={form.code} onChange={(e) => set({ code: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pt-net">{t('payment_terms.net_days')}</Label>
            <Input id="pt-net" inputMode="numeric" value={form.netDays} onChange={(e) => set({ netDays: e.target.value })} />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="pt-name">{t('erp_settings.col_name')}</Label>
            <Input id="pt-name" value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <label className="col-span-2 flex items-center gap-2 text-sm">
            <Switch checked={form.withDiscount} onCheckedChange={(v) => set({ withDiscount: v })} />
            {t('payment_terms.with_discount')}
          </label>
          {form.withDiscount ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="pt-dp">{t('payment_terms.discount_percent')}</Label>
                <Input id="pt-dp" inputMode="decimal" value={form.discountPercent} onChange={(e) => set({ discountPercent: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pt-dd">{t('payment_terms.discount_days')}</Label>
                <Input
                  id="pt-dd"
                  inputMode="numeric"
                  value={form.discountDays}
                  aria-invalid={formError === t('payment_terms.error_discount_days')}
                  onChange={(e) => set({ discountDays: e.target.value })}
                />
              </div>
            </>
          ) : null}
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="pt-print">{t('payment_terms.print_text')}</Label>
            <Input
              id="pt-print"
              value={form.printText}
              placeholder={preview}
              onChange={(e) => set({ printText: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">{t('payment_terms.print_text_hint')}</p>
          </div>
          {formError ? <p className="col-span-2 text-sm text-destructive">{formError}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={saving || formError !== null} title={formError ?? undefined}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('action.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
