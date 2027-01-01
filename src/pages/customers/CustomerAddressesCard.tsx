import { useInvalidate, useList } from '@refinedev/core';
import { useTranslation } from 'react-i18next';
import { Loader2, MapPin, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import type { HydraItemBaseSchema } from '@/api/types/HydraItemBaseSchema.ts';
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
import { Switch } from '@/components/ui/switch';
import { useWorkspaceRole } from '@/hooks/useWorkspaceRole';
import { api } from '@/lib/api';
import { countryName, countryOptions } from '@/lib/countries';
import { apiErrorText } from '@/lib/erpSettings';
import type { Row } from '@/lib/refine';

type AddressType = 'billing' | 'shipping';

type PartnerAddressJsonld = HydraItemBaseSchema & {
  id?: string;
  type: AddressType;
  label?: string | null;
  recipient?: string | null;
  attention?: string | null;
  addressLine1: string;
  addressLine2?: string | null;
  zip: string;
  city: string;
  country: string;
  preferred: boolean;
};

const MERGE_PATCH = { headers: { 'Content-Type': 'application/merge-patch+json' } };
const TYPES: AddressType[] = ['billing', 'shipping'];

/**
 * Billing and shipping addresses in addition to the main address in the form
 * above. One per type is preferred (a star); documents use it, or the main
 * address when a type has none. Editing follows the partner's own rule —
 * owners and admins — the API enforces it, the role here only decides whether
 * the buttons are offered.
 */
export function CustomerAddressesCard({ customerIri, customerName }: { customerIri: string; customerName: string }) {
  const { t } = useTranslation();
  const invalidate = useInvalidate();
  const { isAdmin } = useWorkspaceRole();
  const { result, query } = useList<Row<PartnerAddressJsonld>>({
    resource: 'partner_addresses',
    pagination: { mode: 'off' },
    filters: [{ field: 'customer', operator: 'eq', value: customerIri }],
    queryOptions: { enabled: Boolean(customerIri) },
  });
  const rows = result?.data ?? [];
  const [editing, setEditing] = useState<Row<PartnerAddressJsonld> | AddressType | null>(null);
  const [deleting, setDeleting] = useState<Row<PartnerAddressJsonld> | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => void invalidate({ resource: 'partner_addresses', invalidates: ['list'] });
  const noRight = isAdmin ? undefined : t('partner_address.admin_only');

  const makePreferred = async (row: Row<PartnerAddressJsonld>) => {
    setBusy(true);
    try {
      await api.patch(`/partner_addresses/${row.id}`, { preferred: true }, MERGE_PATCH);
      refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('partner_address.save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.delete(`/partner_addresses/${deleting.id}`);
      toast.success(t('partner_address.deleted'));
      setDeleting(null);
      refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('partner_address.save_failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <MapPin className="size-4 text-muted-foreground" />
          {t('partner_address.title')}
        </CardTitle>
        <CardDescription>{t('partner_address.hint')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        {TYPES.map((type) => {
          const ofType = rows.filter((r) => r.type === type);
          return (
            <section key={type} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{t(`partner_address.type_${type}`)}</h3>
                <Button size="sm" variant="outline" disabled={!isAdmin} title={noRight} onClick={() => setEditing(type)}>
                  <Plus className="size-4" />
                  {t('partner_address.add')}
                </Button>
              </div>
              {query.isLoading ? (
                <Skeleton className="h-20 w-full" />
              ) : ofType.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('partner_address.none_main')}</p>
              ) : (
                <ul className="space-y-2">
                  {ofType.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-2 rounded-md border p-3 text-sm">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          {a.label ? <span className="font-medium">{a.label}</span> : null}
                          {a.preferred ? <Badge variant="secondary">{t('partner_address.preferred')}</Badge> : null}
                        </div>
                        <div>{a.recipient ?? customerName}</div>
                        {a.attention ? <div>{t('partner_address.attention_prefix', { name: a.attention })}</div> : null}
                        <div>{a.addressLine1}</div>
                        {a.addressLine2 ? <div>{a.addressLine2}</div> : null}
                        <div>
                          {a.zip} {a.city}
                        </div>
                        <div className="text-muted-foreground">{countryName(a.country)}</div>
                      </div>
                      <div className="flex shrink-0 items-center">
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={!isAdmin || a.preferred || busy}
                          title={noRight ?? (a.preferred ? t('partner_address.is_preferred') : t('partner_address.make_preferred'))}
                          aria-label={t('partner_address.make_preferred')}
                          onClick={() => void makePreferred(a)}
                        >
                          <Star className={a.preferred ? 'size-4 fill-current' : 'size-4'} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={!isAdmin}
                          title={noRight ?? t('action.edit')}
                          aria-label={t('action.edit')}
                          onClick={() => setEditing(a)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={!isAdmin}
                          title={noRight ?? t('action.delete')}
                          aria-label={t('action.delete')}
                          onClick={() => setDeleting(a)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </CardContent>

      {editing ? (
        <AddressDialog
          customerIri={customerIri}
          address={typeof editing === 'string' ? null : editing}
          type={typeof editing === 'string' ? editing : editing.type}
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
            <AlertDialogTitle>{t('partner_address.delete_title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.preferred ? t('partner_address.delete_preferred_hint') : t('partner_address.delete_hint')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()} disabled={busy}>
              {t('action.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function AddressDialog({
  customerIri,
  address,
  type,
  onClose,
  onSaved,
}: {
  customerIri: string;
  address: Row<PartnerAddressJsonld> | null;
  type: AddressType;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    type,
    label: address?.label ?? '',
    recipient: address?.recipient ?? '',
    attention: address?.attention ?? '',
    addressLine1: address?.addressLine1 ?? '',
    addressLine2: address?.addressLine2 ?? '',
    zip: address?.zip ?? '',
    city: address?.city ?? '',
    country: address?.country ?? 'DE',
    preferred: address?.preferred ?? false,
  });
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const orNull = (v: string) => (v.trim() === '' ? null : v.trim());

  const save = async () => {
    setSaving(true);
    const body = {
      ...form,
      label: orNull(form.label),
      recipient: orNull(form.recipient),
      attention: orNull(form.attention),
      addressLine2: orNull(form.addressLine2),
    };
    try {
      if (address?.id) {
        await api.patch(`/partner_addresses/${address.id}`, body, MERGE_PATCH);
      } else {
        await api.post('/partner_addresses', { ...body, customer: customerIri });
      }
      toast.success(t('partner_address.saved'));
      onSaved();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('partner_address.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  const field = (key: 'label' | 'recipient' | 'attention' | 'addressLine1' | 'addressLine2' | 'zip' | 'city', className = 'col-span-2') => (
    <div className={`space-y-1.5 ${className}`}>
      <Label htmlFor={`pa-${key}`}>{t(`partner_address.field_${key}`)}</Label>
      <Input id={`pa-${key}`} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{address ? t('partner_address.edit') : t('partner_address.add_type', { type: t(`partner_address.type_${type}`) })}</DialogTitle>
          <DialogDescription>{t('partner_address.dialog_hint')}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-3">
          {address ? (
            <div className="col-span-3 space-y-1.5">
              <Label>{t('partner_address.field_type')}</Label>
              <Select value={form.type} onValueChange={(v) => set({ type: v as AddressType })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPES.map((ty) => (
                    <SelectItem key={ty} value={ty}>
                      {t(`partner_address.type_${ty}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {field('label', 'col-span-3')}
          {field('recipient', 'col-span-3')}
          {field('attention', 'col-span-3')}
          {field('addressLine1', 'col-span-3')}
          {field('addressLine2', 'col-span-3')}
          {field('zip', 'col-span-1')}
          {field('city', 'col-span-2')}
          <div className="col-span-3 space-y-1.5">
            <Label>{t('partner_address.field_country')}</Label>
            <Select value={form.country} onValueChange={(v) => set({ country: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {countryOptions(address?.country).map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label className="col-span-3 flex items-center gap-2 text-sm">
            <Switch checked={form.preferred} onCheckedChange={(v) => set({ preferred: v })} />
            {t('partner_address.field_preferred')}
          </label>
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
