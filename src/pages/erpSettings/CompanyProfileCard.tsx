import { useTranslation } from 'react-i18next';
import { Building, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import { apiErrorText } from '@/lib/erpSettings';
import type { CompanyProfileJsonld } from '@/lib/sales';

type Form = Omit<CompanyProfileJsonld, '@id' | '@type' | 'id'>;

const EMPTY: Form = {
  legalName: '',
  addressLine1: '',
  addressLine2: '',
  zip: '',
  city: '',
  country: 'DE',
  vatId: '',
  taxNumber: '',
  baseCurrency: 'EUR',
  iban: '',
  bic: '',
  bankName: '',
  email: '',
  phone: '',
  website: '',
  registerEntry: '',
  managingDirectors: '',
  isSmallBusiness: false,
};

const TEXT_FIELDS: { key: keyof Form; wide?: boolean; upper?: boolean }[] = [
  { key: 'legalName', wide: true },
  { key: 'addressLine1', wide: true },
  { key: 'addressLine2', wide: true },
  { key: 'zip' },
  { key: 'city' },
  { key: 'country', upper: true },
  { key: 'baseCurrency', upper: true },
  { key: 'vatId', upper: true },
  { key: 'taxNumber' },
  { key: 'iban', upper: true },
  { key: 'bic', upper: true },
  { key: 'bankName' },
  { key: 'email' },
  { key: 'phone' },
  { key: 'website' },
  { key: 'registerEntry' },
  { key: 'managingDirectors' },
];

/**
 * The seller details every sales document prints. Posting needs it; the API
 * copies it into each document at posting, so later edits never change a
 * posted document.
 */
export function CompanyProfileCard({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation();
  const [iri, setIri] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const wsId = readAuth(WORKSPACE_STORAGE_KEY);
    api
      .get<{ member: CompanyProfileJsonld[] }>('/company_profiles', { params: { workspace: `/v1/workspaces/${wsId}` } })
      .then((r) => {
        const p = r.data.member?.[0];
        if (p) {
          setIri(p['@id'] ?? null);
          const next = { ...EMPTY };
          for (const k of Object.keys(EMPTY) as (keyof Form)[]) {
            (next as Record<string, unknown>)[k] = p[k] ?? EMPTY[k];
          }
          setForm(next);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true);
    setErrors({});
    const payload: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(form)) {
      payload[k] = typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v;
    }
    try {
      if (iri) {
        await api.patch(iri.replace(/^\/v1/, ''), payload, { headers: { 'Content-Type': 'application/merge-patch+json' } });
      } else {
        const wsId = readAuth(WORKSPACE_STORAGE_KEY);
        const r = await api.post<CompanyProfileJsonld>('/company_profiles', { ...payload, workspace: `/v1/workspaces/${wsId}` });
        setIri(r.data['@id'] ?? null);
      }
      toast.success(t('company_profile.saved'));
    } catch (err) {
      const violations = (err as { response?: { data?: { violations?: { propertyPath: string; message: string }[] } } })
        ?.response?.data?.violations;
      if (violations?.length) {
        setErrors(Object.fromEntries(violations.map((v) => [v.propertyPath || '_', v.message])));
      } else {
        toast.error(apiErrorText(err) ?? t('erp_settings.save_failed'));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Building className="size-4 text-muted-foreground" />
          {t('company_profile.title')}
        </CardTitle>
        <CardDescription>{iri ? t('company_profile.hint') : t('company_profile.missing')}</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <fieldset disabled={!canEdit || saving} className="grid gap-3 sm:grid-cols-2">
              {TEXT_FIELDS.map(({ key, wide, upper }) => (
                <div key={key} className={wide ? 'space-y-1 sm:col-span-2' : 'space-y-1'}>
                  <Label htmlFor={`cp-${key}`}>{t(`company_profile.${key}`)}</Label>
                  <Input
                    id={`cp-${key}`}
                    value={(form[key] as string | null) ?? ''}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, [key]: upper ? e.target.value.toUpperCase() : e.target.value }))
                    }
                    aria-invalid={errors[key] ? true : undefined}
                  />
                  {errors[key] ? <p className="text-xs text-destructive">{errors[key]}</p> : null}
                </div>
              ))}
              <div className="flex items-center gap-3 sm:col-span-2">
                <Switch
                  id="cp-small"
                  checked={form.isSmallBusiness}
                  onCheckedChange={(v) => setForm((f) => ({ ...f, isSmallBusiness: v }))}
                />
                <Label htmlFor="cp-small">{t('company_profile.isSmallBusiness')}</Label>
              </div>
              {errors._ ? <p className="text-sm text-destructive sm:col-span-2">{errors._}</p> : null}
            </fieldset>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={!canEdit || saving} title={canEdit ? undefined : t('erp_settings.admin_only')}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                {t('action.save')}
              </Button>
              {!canEdit ? <span className="text-xs text-muted-foreground">{t('erp_settings.admin_only')}</span> : null}
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
