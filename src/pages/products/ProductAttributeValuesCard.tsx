import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History, Loader2, Save, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/intl';
import { useSupportedLanguages } from '@/lib/languages';
import { useWorkspaceRole } from '@/hooks/useWorkspaceRole';
import {
  useAttributeGroupItems,
  useAttributeGroups,
  useAttributeOptions,
  useAttributeSets,
  useProductAttributes,
  type ProductAttributeJsonld,
  type ProductAttributeOptionJsonld,
} from '@/lib/productAttributes';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

const MERGE_PATCH = { headers: { 'Content-Type': 'application/merge-patch+json' } };
const NONE = '__none__';

type Value = string | number | boolean | string[] | null;

type StoredValue = {
  attribute: string;
  code: string;
  channel: string;
  locale: string;
  value: Value;
  inSet: boolean;
};

type ValuesResponse = { attributeSet: string | null; values: StoredValue[] };

type HistoryEntry = {
  attributeCode: string;
  channel: string;
  locale: string;
  oldValue: Value;
  newValue: Value;
  user: string | null;
  createdAt: string;
};

/** Draft key: only default-channel values are edited here (channel values belong to the channel export). */
const keyOf = (code: string, locale = '') => `${code}|${locale}`;

const isEmpty = (v: Value | undefined) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

const same = (a: Value | undefined, b: Value | undefined) =>
  (isEmpty(a) && isEmpty(b)) || JSON.stringify(a) === JSON.stringify(b);

/**
 * Attribute values of one article (erp-plan 2.7): the set decides the tabs
 * and required fields; values of attributes outside the set stay and are
 * listed separately, so switching the set never loses anything. Saving sends
 * only what changed; a rejected entry marks its field.
 */
export function ProductAttributeValuesCard({ productId }: { productId: string }) {
  const { t, i18n } = useTranslation();
  const { role, isAdmin } = useWorkspaceRole();
  // Values need catalog.manage (members by default); the set is a product field (owner/admin).
  const canWrite = role !== null && role !== 'guest';
  const { languages } = useSupportedLanguages();

  const { rows: attributes } = useProductAttributes();
  const { rows: options } = useAttributeOptions();
  const { rows: sets } = useAttributeSets();
  const { rows: groups } = useAttributeGroups();
  const { rows: items } = useAttributeGroupItems();

  const [loaded, setLoaded] = useState<ValuesResponse | null>(null);
  const [draft, setDraft] = useState<Record<string, Value>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [historyFor, setHistoryFor] = useState<ProductAttributeJsonld | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<ValuesResponse>(`/products/${productId}/attribute_values`)
      .then(({ data }) => {
        if (cancelled) return;
        setLoaded(data);
        setDraft({});
        setErrors({});
      })
      .catch(() => {
        if (!cancelled) toast.error(t('product_values.load_failed'));
      });
    return () => {
      cancelled = true;
    };
  }, [productId, t]);

  const byIri = useMemo(() => new Map(attributes.map((a) => [a['@id'], a])), [attributes]);
  const byCode = useMemo(() => new Map(attributes.map((a) => [a.code, a])), [attributes]);
  const optionsOf = useMemo(() => {
    const m = new Map<string, ProductAttributeOptionJsonld[]>();
    for (const o of [...options].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))) {
      m.set(o.attribute, [...(m.get(o.attribute) ?? []), o]);
    }
    return m;
  }, [options]);
  const optionName = useMemo(() => new Map(options.map((o) => [o['@id'], o.name])), [options]);

  const stored = useMemo(() => {
    const m: Record<string, Value> = {};
    for (const v of loaded?.values ?? []) {
      if (v.channel === '') m[keyOf(v.code, v.locale)] = v.value;
    }
    return m;
  }, [loaded]);
  const channelValueCount = useMemo(() => {
    const m: Record<string, number> = {};
    for (const v of loaded?.values ?? []) {
      if (v.channel !== '') m[v.code] = (m[v.code] ?? 0) + 1;
    }
    return m;
  }, [loaded]);

  const setIri = loaded?.attributeSet ?? null;
  const tabs = useMemo(() => {
    if (!setIri) return [];
    return groups
      .filter((g) => g.attributeSet === setIri)
      .sort((a, b) => a.position - b.position)
      .map((g) => ({
        group: g,
        attributes: items
          .filter((i) => i.group === g['@id'])
          .sort((a, b) => a.position - b.position)
          .map((i) => byIri.get(i.attribute))
          .filter((a): a is ProductAttributeJsonld => Boolean(a) && !a!.isArchived),
      }));
  }, [setIri, groups, items, byIri]);

  const inSetCodes = useMemo(() => new Set(tabs.flatMap((tab) => tab.attributes.map((a) => a.code))), [tabs]);
  const outsideSet = useMemo(() => {
    const codes = new Set((loaded?.values ?? []).filter((v) => !inSetCodes.has(v.code)).map((v) => v.code));
    return [...codes]
      .map((c) => byCode.get(c))
      .filter((a): a is ProductAttributeJsonld => Boolean(a) && !a!.isArchived)
      .sort((a, b) => a.position - b.position || a.code.localeCompare(b.code));
  }, [loaded, inSetCodes, byCode]);

  const current = (key: string): Value => (key in draft ? draft[key] : (stored[key] ?? null));
  const changedKeys = Object.keys(draft).filter((k) => !same(draft[k], stored[k]));

  const setValue = (key: string, value: Value) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => {
      if (!(key in e)) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const save = async () => {
    const entries = changedKeys.map((k) => {
      const [code, locale] = k.split('|');
      const v = draft[k];
      return { key: k, body: { attribute: code, locale, value: isEmpty(v) ? null : v } };
    });
    setSaving(true);
    try {
      const { data } = await api.patch<ValuesResponse>(
        `/products/${productId}/attribute_values`,
        { values: entries.map((e) => e.body) },
        { headers: { 'Content-Type': 'application/json' } },
      );
      setLoaded(data);
      setDraft({});
      setErrors({});
      toast.success(t('product_values.saved', { count: entries.length }));
    } catch (err) {
      const res = (err as { response?: { status?: number; data?: { violations?: { propertyPath: string; message: string }[] } } })
        .response;
      if (res?.status === 422 && res.data?.violations) {
        const next: Record<string, string> = {};
        for (const v of res.data.violations) {
          const idx = Number(/values\[(\d+)]/.exec(v.propertyPath)?.[1]);
          const entry = Number.isInteger(idx) ? entries[idx] : undefined;
          if (entry) next[entry.key] = v.message;
        }
        setErrors(next);
        toast.error(t('product_values.save_invalid'));
      } else {
        toast.error(t('product_values.save_failed'));
      }
    } finally {
      setSaving(false);
    }
  };

  const changeSet = async (value: string) => {
    const attributeSet = value === NONE ? null : value;
    try {
      await api.patch(`/products/${productId}`, { attributeSet }, MERGE_PATCH);
      setLoaded((l) => (l ? { ...l, attributeSet } : l));
      // inSet flags come from the server.
      const { data } = await api.get<ValuesResponse>(`/products/${productId}/attribute_values`);
      setLoaded(data);
      toast.success(t('product_values.set_changed'));
    } catch {
      toast.error(t('product_values.set_change_failed'));
    }
  };

  const formatValue = (attribute: ProductAttributeJsonld | undefined, v: Value): string => {
    if (isEmpty(v)) return '—';
    if (attribute?.inputType === 'boolean') return v ? t('common.yes') : t('common.no');
    if (Array.isArray(v)) return v.map((iri) => optionName.get(iri) ?? '?').join(', ');
    if (attribute?.inputType === 'select') return optionName.get(String(v)) ?? '?';
    return String(v);
  };

  const label = (a: ProductAttributeJsonld) => a.nameTranslations?.[i18n.language] || a.name;
  const extraLocales = languages.filter((l) => l !== languages[0]);

  const renderField = (a: ProductAttributeJsonld) => {
    const key = keyOf(a.code);
    const id = `pv-${a.code}`;
    const disabled = !canWrite;
    const unit = a.unit ? <span className="text-sm text-muted-foreground">{a.unit}</span> : null;
    const channelCount = channelValueCount[a.code] ?? 0;

    return (
      <div key={a.code} className="space-y-1.5">
        <div className="flex items-center gap-2">
          <Label htmlFor={id}>
            {label(a)}
            {a.isRequired ? <span aria-hidden="true"> *</span> : null}
          </Label>
          {channelCount > 0 ? (
            <Badge variant="outline" title={t('product_values.channel_values_hint')}>
              {t('product_values.channel_values', { count: channelCount })}
            </Badge>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="ml-auto size-7"
            aria-label={t('product_values.history_named', { name: label(a) })}
            onClick={() => setHistoryFor(a)}
          >
            <History className="size-3.5" />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <ValueInput
            id={id}
            attribute={a}
            options={optionsOf.get(a['@id']) ?? []}
            value={current(key)}
            storedValue={stored[key] ?? null}
            disabled={disabled}
            required={a.isRequired}
            invalid={Boolean(errors[key])}
            onChange={(v) => setValue(key, v)}
          />
          {unit}
        </div>
        {a.isTranslatable
          ? extraLocales.map((locale) => {
              const lk = keyOf(a.code, locale);
              return (
                <div key={locale} className="flex items-center gap-2 pl-4">
                  <Label htmlFor={`${id}-${locale}`} className="w-8 text-xs uppercase text-muted-foreground">
                    {locale}
                  </Label>
                  <ValueInput
                    id={`${id}-${locale}`}
                    attribute={a}
                    options={[]}
                    value={current(lk)}
                    storedValue={stored[lk] ?? null}
                    disabled={disabled}
                    required={false}
                    invalid={Boolean(errors[lk])}
                    onChange={(v) => setValue(lk, v)}
                  />
                  {errors[lk] ? <p className="text-sm text-destructive">{errors[lk]}</p> : null}
                </div>
              );
            })
          : null}
        {errors[key] ? (
          <p className="text-sm text-destructive" role="alert">
            {errors[key]}
          </p>
        ) : null}
      </div>
    );
  };

  if (!loaded) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 pt-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> {t('product_values.loading')}
        </CardContent>
      </Card>
    );
  }

  const saveDisabledReason = !canWrite
    ? t('product_values.read_only')
    : changedKeys.length === 0
      ? t('product_values.nothing_changed')
      : undefined;

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center gap-3 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <SlidersHorizontal className="size-4" /> {t('product_values.heading')}
        </CardTitle>
        <div className="ml-auto flex items-center gap-2">
          <Label htmlFor="pv-set" className="text-sm font-normal text-muted-foreground">
            {t('product_values.set')}
          </Label>
          <Select value={setIri ?? NONE} onValueChange={(v) => void changeSet(v)} disabled={!isAdmin}>
            <SelectTrigger id="pv-set" className="w-48" title={isAdmin ? undefined : t('product_values.set_admin_only')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t('product_values.no_set')}</SelectItem>
              {[...sets]
                .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
                .map((s) => (
                  <SelectItem key={s['@id']} value={s['@id']}>
                    {s.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <span title={saveDisabledReason}>
            <Button type="button" size="sm" onClick={() => void save()} disabled={Boolean(saveDisabledReason) || saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {changedKeys.length > 0 ? t('product_values.save_count', { count: changedKeys.length }) : t('product_values.save')}
            </Button>
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {!setIri ? (
          <p className="text-sm text-muted-foreground">
            {sets.length === 0 ? t('product_values.no_sets_yet') : t('product_values.choose_set')}
          </p>
        ) : tabs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('product_values.set_empty')}</p>
        ) : (
          <Tabs defaultValue={tabs[0].group['@id']}>
            <TabsList className="flex-wrap">
              {tabs.map(({ group, attributes: attrs }) => {
                const bad = attrs.some((a) => errors[keyOf(a.code)]);
                return (
                  <TabsTrigger key={group['@id']} value={group['@id']} className={bad ? 'text-destructive' : undefined}>
                    {group.nameTranslations?.[i18n.language] || group.name}
                  </TabsTrigger>
                );
              })}
            </TabsList>
            {tabs.map(({ group, attributes: attrs }) => (
              <TabsContent key={group['@id']} value={group['@id']} className="pt-2">
                {attrs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('product_attributes.group_no_attributes')}</p>
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">{attrs.map(renderField)}</div>
                )}
              </TabsContent>
            ))}
          </Tabs>
        )}

        {outsideSet.length > 0 ? (
          <section className="space-y-3 border-t pt-4" aria-labelledby="pv-outside">
            <div>
              <h4 id="pv-outside" className="text-sm font-medium">
                {setIri ? t('product_values.outside_set') : t('product_values.without_set')}
              </h4>
              <p className="text-sm text-muted-foreground">
                {setIri ? t('product_values.outside_set_hint') : t('product_values.without_set_hint')}
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">{outsideSet.map(renderField)}</div>
          </section>
        ) : null}
      </CardContent>

      <HistoryDialog
        productId={productId}
        attribute={historyFor}
        format={formatValue}
        canRestore={canWrite}
        onClose={() => setHistoryFor(null)}
        onRestore={(entry) => {
          if (!historyFor) return;
          setValue(keyOf(historyFor.code, entry.locale), entry.oldValue);
          setHistoryFor(null);
          toast.message(t('product_values.restore_pending'));
        }}
      />
    </Card>
  );
}

function ValueInput({
  id,
  attribute,
  options,
  value,
  storedValue,
  disabled,
  required,
  invalid,
  onChange,
}: {
  id: string;
  attribute: ProductAttributeJsonld;
  options: ProductAttributeOptionJsonld[];
  value: Value;
  storedValue: Value;
  disabled: boolean;
  required: boolean;
  invalid: boolean;
  onChange: (v: Value) => void;
}) {
  const { t } = useTranslation();
  const aria = { 'aria-invalid': invalid || undefined, 'aria-required': required || undefined };

  switch (attribute.inputType) {
    case 'textarea':
      return (
        <Textarea id={id} value={(value as string) ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} rows={3} {...aria} />
      );
    case 'number':
      return (
        <Input
          id={id}
          type="number"
          step={1}
          value={value === null ? '' : String(value)}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
          {...aria}
        />
      );
    case 'decimal':
      return (
        <Input
          id={id}
          inputMode="decimal"
          value={value === null ? '' : String(value)}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          {...aria}
        />
      );
    case 'date':
      return <Input id={id} type="date" value={(value as string) ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} {...aria} />;
    case 'boolean':
      return (
        <Select
          value={value === null ? NONE : value ? 'true' : 'false'}
          onValueChange={(v) => onChange(v === NONE ? null : v === 'true')}
          disabled={disabled}
        >
          <SelectTrigger id={id} className="w-40" {...aria}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>—</SelectItem>
            <SelectItem value="true">{t('common.yes')}</SelectItem>
            <SelectItem value="false">{t('common.no')}</SelectItem>
          </SelectContent>
        </Select>
      );
    case 'select': {
      // An archived option stays selectable only while it is the stored value.
      const visible = options.filter((o) => !o.isArchived || o['@id'] === storedValue);
      return (
        <Select value={(value as string) ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)} disabled={disabled}>
          <SelectTrigger id={id} className="w-full" {...aria}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>—</SelectItem>
            {visible.map((o) => (
              <SelectItem key={o['@id']} value={o['@id']}>
                <span className="flex items-center gap-2">
                  {o.swatch ? <span className="size-3 rounded-full border" style={{ background: o.swatch }} aria-hidden="true" /> : null}
                  {o.name}
                  {o.isArchived ? <span className="text-muted-foreground">({t('product_attributes.flag_archived')})</span> : null}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    case 'multiselect': {
      const selected = Array.isArray(value) ? value : [];
      const storedList = Array.isArray(storedValue) ? storedValue : [];
      const visible = options.filter((o) => !o.isArchived || storedList.includes(o['@id']));
      if (visible.length === 0) {
        return <p className="text-sm text-muted-foreground">{t('product_attributes.options_empty')}</p>;
      }
      return (
        <div id={id} role="group" className="flex flex-wrap gap-x-4 gap-y-2" {...aria}>
          {visible.map((o) => {
            const cid = `${id}-${o.id}`;
            return (
              <label key={o['@id']} htmlFor={cid} className="flex items-center gap-2 text-sm">
                <Checkbox
                  id={cid}
                  checked={selected.includes(o['@id'])}
                  disabled={disabled}
                  onCheckedChange={(checked) =>
                    onChange(checked ? [...selected, o['@id']] : selected.filter((iri) => iri !== o['@id']))
                  }
                />
                {o.swatch ? <span className="size-3 rounded-full border" style={{ background: o.swatch }} aria-hidden="true" /> : null}
                {o.name}
              </label>
            );
          })}
        </div>
      );
    }
    default:
      return <Input id={id} value={(value as string) ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} maxLength={255} {...aria} />;
  }
}

function HistoryDialog({
  productId,
  attribute,
  format,
  canRestore,
  onClose,
  onRestore,
}: {
  productId: string;
  attribute: ProductAttributeJsonld | null;
  format: (a: ProductAttributeJsonld | undefined, v: Value) => string;
  canRestore: boolean;
  onClose: () => void;
  onRestore: (entry: HistoryEntry) => void;
}) {
  const { t } = useTranslation();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);

  useEffect(() => {
    if (!attribute) return;
    let cancelled = false;
    api
      .get<{ member: HistoryEntry[] }>(`/products/${productId}/attribute_values/history`, { params: { attribute: attribute.code } })
      .then(({ data }) => {
        if (!cancelled) setEntries(data.member.filter((e) => e.channel === ''));
      })
      .catch(() => {
        if (!cancelled) setEntries([]);
      });
    return () => {
      cancelled = true;
      setEntries(null);
    };
  }, [productId, attribute]);

  return (
    <Dialog open={attribute !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('product_values.history_title', { name: attribute?.name ?? '' })}</DialogTitle>
          <DialogDescription>{t('product_values.history_hint')}</DialogDescription>
        </DialogHeader>
        {entries === null ? (
          <Loader2 className="size-4 animate-spin" />
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('product_values.history_empty')}</p>
        ) : (
          <ol className="max-h-96 space-y-3 overflow-y-auto">
            {entries.map((e, i) => (
              <li key={i} className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                  <span>{formatDateTime(e.createdAt)}</span>
                  <span>·</span>
                  <span>{e.user ?? t('product_values.history_system')}</span>
                  {e.locale ? <Badge variant="outline">{e.locale}</Badge> : null}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="line-through decoration-muted-foreground/60">{format(attribute ?? undefined, e.oldValue)}</span>
                  <span aria-hidden="true">→</span>
                  <span className="font-medium">{format(attribute ?? undefined, e.newValue)}</span>
                  {canRestore ? (
                    <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={() => onRestore(e)}>
                      {t('product_values.restore_before')}
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
