import { useList } from '@refinedev/core';
import { useTranslation } from 'react-i18next';
import { Clock, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { CustomerCombobox } from '@/components/CustomerCombobox';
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { ProjectJsonld } from '@/api/types/project/Jsonld';
import type { TypeOfWorkJsonld } from '@/api/types/typeOfWork/Jsonld';
import type { UserJsonld } from '@/api/types/user/Jsonld';
import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import { parseMinor, type HourlyRate } from '@/lib/billing';
import { apiErrorText, useWorkspaceList } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { formatMoney } from '@/lib/money';
import type { Row } from '@/lib/refine';
import { useCapability } from '@/lib/sales';

const NONE = '__none__';
const MERGE_PATCH = { headers: { 'Content-Type': 'application/merge-patch+json' } };

type Lookup = { projects: Row<ProjectJsonld>[]; users: Row<UserJsonld>[]; types: Row<TypeOfWorkJsonld>[] };

/**
 * Stundensätze (module billing_services). Every criterion left empty matches
 * anything; the most specific rate wins (project, customer, person, type of
 * work, default) — the card says so, the table lists the most specific first.
 */
export function HourlyRatesPage() {
  const { t } = useTranslation();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('billing_services');
  const { allowed: canManage, isLoading: rightsLoading } = useCapability('hourly_rate.manage');
  const list = useWorkspaceList<HourlyRate & { '@type': string }>('hourly_rates', on && canManage);
  const { isLoading, refresh } = list;
  const rows = list.rows as unknown as HourlyRate[];
  const [editing, setEditing] = useState<HourlyRate | 'new' | null>(null);
  const [deleting, setDeleting] = useState<HourlyRate | null>(null);

  const { result: projects } = useList<Row<ProjectJsonld>>({ resource: 'projects', pagination: { mode: 'off' }, queryOptions: { enabled: on && canManage } });
  const { result: users } = useList<Row<UserJsonld>>({ resource: 'users', pagination: { mode: 'off' }, queryOptions: { enabled: on && canManage } });
  const { result: types } = useList<Row<TypeOfWorkJsonld>>({ resource: 'types_of_work', pagination: { mode: 'off' }, queryOptions: { enabled: on && canManage } });
  const lookup: Lookup = { projects: projects?.data ?? [], users: users?.data ?? [], types: types?.data ?? [] };
  const specificity = (r: HourlyRate) => (r.project ? 8 : 0) + (r.customer ? 4 : 0) + (r.user ? 2 : 0) + (r.typeOfWork ? 1 : 0);
  const sorted = [...rows].sort((a, b) => specificity(b) - specificity(a) || (b.validFrom ?? '').localeCompare(a.validFrom ?? ''));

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

  const remove = async () => {
    if (!deleting) return;
    try {
      await api.delete(`/hourly_rates/${deleting.id}`);
      toast.success(t('billing.rate_deleted'));
      refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('erp_settings.save_failed'));
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-2xl">
          <Clock className="size-6 text-muted-foreground" />
          {t('billing.rates_title')}
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('billing.rates_intro')}</p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div className="space-y-1.5">
            <CardTitle className="text-base">{t('billing.rates_card')}</CardTitle>
            <CardDescription>{t('billing.rates_order')}</CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={!canManage}
            title={canManage || rightsLoading ? undefined : t('billing.no_rate_right')}
            onClick={() => setEditing('new')}
          >
            <Plus className="size-4" />
            {t('billing.rate_add')}
          </Button>
        </CardHeader>
        <CardContent>
          {!rightsLoading && !canManage ? (
            <p className="text-sm text-muted-foreground">{t('billing.no_rate_right')}</p>
          ) : isLoading || rightsLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : sorted.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('billing.rates_empty')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('billing.col_applies_to')}</TableHead>
                  <TableHead className="w-32 text-right">{t('billing.col_rate')}</TableHead>
                  <TableHead className="w-32">{t('billing.col_valid_from')}</TableHead>
                  <TableHead>{t('billing.col_note')}</TableHead>
                  <TableHead className="w-24" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <CriteriaBadges rate={r} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(r.rateMinor, r.currency)}</TableCell>
                    <TableCell>{r.validFrom ? formatDate(r.validFrom) : t('billing.always')}</TableCell>
                    <TableCell className="text-muted-foreground">{r.note}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" className="size-8" onClick={() => setEditing(r)} aria-label={t('billing.rate_edit')}>
                        <Pencil className="size-4" />
                      </Button>
                      <Button variant="ghost" size="icon" className="size-8" onClick={() => setDeleting(r)} aria-label={t('billing.rate_delete')}>
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {editing !== null ? (
        <RateDialog
          rate={editing === 'new' ? null : editing}
          lookup={lookup}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      ) : null}

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('billing.rate_delete_title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('billing.rate_delete_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>{t('billing.rate_delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CriteriaBadges({ rate }: { rate: HourlyRate }) {
  const { t } = useTranslation();
  const parts: [string, string][] = [];
  if (rate.project) parts.push([t('billing.dim_project'), rate.projectName ?? '…']);
  if (rate.customer) parts.push([t('billing.dim_customer'), rate.customerName ?? '…']);
  if (rate.user) parts.push([t('billing.dim_user'), rate.userName ?? '…']);
  if (rate.typeOfWork) parts.push([t('billing.dim_type'), rate.typeOfWorkName ?? '…']);
  if (parts.length === 0) return <Badge variant="secondary">{t('billing.default_rate')}</Badge>;
  return (
    <div className="flex flex-wrap gap-1">
      {parts.map(([label, value]) => (
        <Badge key={label} variant="outline" className="font-normal">
          <span className="text-muted-foreground">{label}:</span>&nbsp;{value}
        </Badge>
      ))}
    </div>
  );
}

function RateDialog({ rate, lookup, onClose, onSaved }: { rate: HourlyRate | null; lookup: Lookup; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [customer, setCustomer] = useState<string | null>(rate?.customer ?? null);
  const [project, setProject] = useState<string>(rate?.project ?? NONE);
  const [user, setUser] = useState<string>(rate?.user ?? NONE);
  const [type, setType] = useState<string>(rate?.typeOfWork ?? NONE);
  const [amount, setAmount] = useState(rate ? (rate.rateMinor / 100).toFixed(2).replace('.', ',') : '');
  const [currency, setCurrency] = useState(rate?.currency ?? 'EUR');
  const [validFrom, setValidFrom] = useState(rate?.validFrom?.slice(0, 10) ?? '');
  const [note, setNote] = useState(rate?.note ?? '');
  const [saving, setSaving] = useState(false);
  const minor = parseMinor(amount);

  // A project already names its customer: offer only the chosen customer's projects.
  const projects = lookup.projects.filter((p) => !customer || p.customer === customer);

  const save = async () => {
    if (minor === null) return;
    setSaving(true);
    const body = {
      customer,
      project: project === NONE ? null : project,
      user: user === NONE ? null : user,
      typeOfWork: type === NONE ? null : type,
      rateMinor: minor,
      currency: currency.trim().toUpperCase(),
      validFrom: validFrom || null,
      note: note.trim() || null,
    };
    try {
      if (rate) {
        await api.patch(`/hourly_rates/${rate.id}`, body, MERGE_PATCH);
      } else {
        await api.post('/hourly_rates', { ...body, workspace: `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}` });
      }
      toast.success(t('billing.rate_saved'));
      onSaved();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('erp_settings.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{rate ? t('billing.rate_edit') : t('billing.rate_add')}</DialogTitle>
          <DialogDescription>{t('billing.rate_dialog_hint')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="space-y-1 sm:col-span-2">
            <Label>{t('billing.dim_customer')}</Label>
            <CustomerCombobox
              value={customer}
              onChange={(v) => {
                setCustomer(v);
                setProject(NONE);
              }}
              placeholder={t('billing.any')}
              className="w-full"
            />
          </div>
          <DimensionSelect label={t('billing.dim_project')} value={project} onChange={setProject} options={projects.map((p) => [p['@id'] ?? '', p.name ?? ''])} />
          <DimensionSelect
            label={t('billing.dim_user')}
            value={user}
            onChange={setUser}
            options={lookup.users.map((u) => [u['@id'] ?? '', u.fullName || [u.firstName, u.lastName].filter(Boolean).join(' ') || (u.email ?? '')])}
          />
          <DimensionSelect
            label={t('billing.dim_type')}
            value={type}
            onChange={setType}
            options={lookup.types.filter((ty) => !ty.isArchived || ty['@id'] === rate?.typeOfWork).map((ty) => [ty['@id'] ?? '', ty.name ?? ''])}
          />
          <div className="space-y-1">
            <Label htmlFor="rate-from">{t('billing.col_valid_from')}</Label>
            <Input id="rate-from" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rate-amount">{t('billing.rate_amount')}</Label>
            <Input id="rate-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={amount !== '' && minor === null ? true : undefined} />
            {amount !== '' && minor === null ? <p className="text-xs text-destructive">{t('billing.rate_amount_invalid')}</p> : null}
          </div>
          <div className="space-y-1">
            <Label htmlFor="rate-currency">{t('billing.currency')}</Label>
            <Input id="rate-currency" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="rate-note">{t('billing.col_note')}</Label>
            <Input id="rate-note" value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} />
          </div>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('action.cancel')}
            </Button>
            <Button type="submit" disabled={saving || minor === null} title={minor === null ? t('billing.rate_amount_missing') : undefined}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {t('action.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DimensionSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{t('billing.any')}</SelectItem>
          {options
            .filter(([iri]) => iri)
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([iri, name]) => (
              <SelectItem key={iri} value={iri}>
                {name}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </div>
  );
}
