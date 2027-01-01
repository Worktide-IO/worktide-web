import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import { apiErrorText } from '@/lib/erpSettings';
import {
  type AttributeInputType,
  canBeTranslatable,
  canBeVariantAxis,
  INPUT_TYPES,
  type ProductAttributeJsonld,
  suggestCode,
  violationsByField,
} from '@/lib/productAttributes';
import type { Row } from '@/lib/refine';

const MERGE_PATCH = { headers: { 'Content-Type': 'application/merge-patch+json' } };

type FlagKey =
  | 'isRequired'
  | 'isFilterable'
  | 'isSearchable'
  | 'isSortable'
  | 'isComparable'
  | 'isVariantAxis'
  | 'isChannelScoped'
  | 'isTranslatable';

const FLAGS: { key: FlagKey; label: string; hint: string }[] = [
  { key: 'isRequired', label: 'flag_required', hint: 'flag_required_hint' },
  { key: 'isFilterable', label: 'flag_filterable', hint: 'flag_filterable_hint' },
  { key: 'isSearchable', label: 'flag_searchable', hint: 'flag_searchable_hint' },
  { key: 'isSortable', label: 'flag_sortable', hint: 'flag_sortable_hint' },
  { key: 'isComparable', label: 'flag_comparable', hint: 'flag_comparable_hint' },
  { key: 'isVariantAxis', label: 'flag_variant_axis', hint: 'flag_variant_axis_hint' },
  { key: 'isChannelScoped', label: 'flag_channel_scoped', hint: 'flag_channel_scoped_hint' },
  { key: 'isTranslatable', label: 'flag_translatable', hint: 'flag_translatable_hint' },
];

export function AttributeDialog({
  attribute,
  nextPosition,
  onClose,
  onSaved,
}: {
  attribute: Row<ProductAttributeJsonld> | null;
  nextPosition: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const isNew = attribute === null;
  const [form, setForm] = useState({
    name: attribute?.name ?? '',
    code: attribute?.code ?? '',
    nameEn: attribute?.nameTranslations?.en ?? '',
    inputType: attribute?.inputType ?? ('text' as AttributeInputType),
    unit: attribute?.unit ?? '',
    isRequired: attribute?.isRequired ?? false,
    isFilterable: attribute?.isFilterable ?? false,
    isSearchable: attribute?.isSearchable ?? false,
    isSortable: attribute?.isSortable ?? false,
    isComparable: attribute?.isComparable ?? false,
    isVariantAxis: attribute?.isVariantAxis ?? false,
    isChannelScoped: attribute?.isChannelScoped ?? false,
    isTranslatable: attribute?.isTranslatable ?? false,
  });
  // The code follows the name until someone edits it by hand.
  const [codeTouched, setCodeTouched] = useState(!isNew);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  /** Why a flag cannot be switched on for the chosen type, or null. */
  const flagBlocked = (key: FlagKey): string | null => {
    if (key === 'isVariantAxis' && !canBeVariantAxis(form.inputType)) return t('product_attributes.variant_axis_select_only');
    if (key === 'isTranslatable' && !canBeTranslatable(form.inputType)) return t('product_attributes.translatable_text_only');
    return null;
  };

  const missing = form.name.trim() === '' ? t('product_attributes.error_name') : form.code.trim() === '' ? t('product_attributes.error_code') : null;

  const save = async () => {
    setSaving(true);
    setErrors({});
    const flags = Object.fromEntries(FLAGS.map(({ key }) => [key, form[key] && flagBlocked(key) === null]));
    const body = {
      name: form.name.trim(),
      nameTranslations: form.nameEn.trim() ? { ...(attribute?.nameTranslations ?? {}), en: form.nameEn.trim() } : {},
      inputType: form.inputType,
      unit: form.unit.trim() || null,
      ...flags,
    };
    try {
      if (isNew) {
        await api.post('/product_attributes', {
          ...body,
          code: form.code.trim(),
          position: nextPosition,
          workspace: `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}`,
        });
      } else {
        await api.patch(`/product_attributes/${attribute.id}`, body, MERGE_PATCH);
      }
      toast.success(t('product_attributes.saved'));
      onSaved();
    } catch (err) {
      const fieldErrors = violationsByField(err);
      if (fieldErrors) {
        setErrors(fieldErrors);
        toast.error(t('product_attributes.save_invalid'));
      } else {
        toast.error(apiErrorText(err) ?? t('toast.could_not_save'));
      }
    } finally {
      setSaving(false);
    }
  };

  const fieldError = (key: string) =>
    errors[key] ? <p className="text-xs text-destructive">{errors[key]}</p> : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isNew ? t('product_attributes.add') : attribute.name}</DialogTitle>
          <DialogDescription>{t('product_attributes.dialog_hint')}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="pa-name">{t('product_attributes.field_name')}</Label>
            <Input
              id="pa-name"
              value={form.name}
              aria-invalid={Boolean(errors.name)}
              onChange={(e) => set({ name: e.target.value, ...(codeTouched ? {} : { code: suggestCode(e.target.value) }) })}
            />
            {fieldError('name')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pa-name-en">{t('product_attributes.field_name_en')}</Label>
            <Input id="pa-name-en" value={form.nameEn} aria-invalid={Boolean(errors.nameTranslations)} onChange={(e) => set({ nameEn: e.target.value })} />
            {fieldError('nameTranslations')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pa-code">{t('product_attributes.field_code')}</Label>
            <Input
              id="pa-code"
              className="font-mono"
              value={form.code}
              disabled={!isNew}
              title={isNew ? undefined : t('product_attributes.code_fixed')}
              aria-invalid={Boolean(errors.code)}
              onChange={(e) => {
                setCodeTouched(true);
                set({ code: e.target.value });
              }}
            />
            {errors.code ? fieldError('code') : (
              <p className="text-xs text-muted-foreground">
                {t(isNew ? 'product_attributes.code_hint' : 'product_attributes.code_fixed')}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pa-unit">{t('product_attributes.field_unit')}</Label>
            <Input id="pa-unit" value={form.unit} placeholder={t('product_attributes.unit_placeholder')} onChange={(e) => set({ unit: e.target.value })} />
            {fieldError('unit')}
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="pa-type">{t('product_attributes.field_type')}</Label>
            <Select value={form.inputType} onValueChange={(v) => set({ inputType: v as AttributeInputType })}>
              <SelectTrigger id="pa-type" aria-invalid={Boolean(errors.inputType)}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INPUT_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {t(`product_attributes.type_${type}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.inputType ? fieldError('inputType') : !isNew ? (
              <p className="text-xs text-muted-foreground">{t('product_attributes.type_fixed_hint')}</p>
            ) : null}
          </div>
          <fieldset className="col-span-2 grid gap-2 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-medium">{t('product_attributes.field_flags')}</legend>
            {FLAGS.map(({ key, label, hint }) => {
              const blocked = flagBlocked(key);
              return (
                <label key={key} className="flex items-start gap-2 text-sm" title={blocked ?? undefined}>
                  <Switch
                    className="mt-0.5"
                    checked={form[key] && blocked === null}
                    disabled={blocked !== null}
                    onCheckedChange={(v) => set({ [key]: v } as Partial<typeof form>)}
                  />
                  <span className={blocked ? 'text-muted-foreground' : undefined}>
                    {t(`product_attributes.${label}`)}
                    <span className="block text-xs text-muted-foreground">{blocked ?? t(`product_attributes.${hint}`)}</span>
                    {fieldError(key)}
                  </span>
                </label>
              );
            })}
          </fieldset>
          {errors._ ? <p className="col-span-2 text-sm text-destructive">{errors._}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={saving || missing !== null} title={missing ?? undefined}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('action.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
