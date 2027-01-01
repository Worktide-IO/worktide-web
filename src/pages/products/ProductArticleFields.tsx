import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { Controller, type Control, type FieldValues, type UseFormRegister } from 'react-hook-form';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { isValidGtin, parseMoney, UNIT_CODES } from '@/lib/articles';
import { useTaxCodes } from '@/lib/erpSettings';
import { useWorkspaceModules } from '@/lib/modules';

const NONE = '__none__';

/**
 * Article data of a product (E5a): SKU, price, unit, GTIN and the tax code a
 * new document line takes. Part of the product form; the tax code only
 * appears with the sales module, where tax codes exist.
 */
export function ProductArticleFields({
  control,
  register,
  gtinError,
}: {
  control: Control<FieldValues>;
  register: UseFormRegister<FieldValues>;
  gtinError?: string;
}) {
  const { t } = useTranslation();
  const { isEnabled } = useWorkspaceModules();
  const sales = isEnabled('sales');
  const taxCodes = useTaxCodes(sales).rows.filter((c) => c.active);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('article.title')}</CardTitle>
      </CardHeader>
      <CardContent className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="grid gap-1.5">
          <Label htmlFor="article-sku">{t('article.sku')}</Label>
          <Input id="article-sku" className="font-mono" {...register('sku', { setValueAs: (v: string) => (v?.trim() ? v.trim() : null) })} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="article-price">{t('article.price')}</Label>
          <Controller
            control={control}
            name="priceCents"
            rules={{ validate: (v) => v === null || v === undefined || Number.isFinite(v) || t('article.price_invalid') }}
            render={({ field, fieldState }) => (
              <>
                <MoneyInput id="article-price" cents={field.value as number | null | undefined} onChange={field.onChange} />
                {fieldState.error ? <p className="text-xs text-destructive">{fieldState.error.message}</p> : null}
              </>
            )}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="article-gtin">{t('article.gtin')}</Label>
          <Input
            id="article-gtin"
            inputMode="numeric"
            className="font-mono"
            aria-invalid={gtinError ? true : undefined}
            {...register('gtin', {
              setValueAs: (v: string) => (v?.trim() ? v.replace(/[\s-]+/g, '') : null),
              validate: (v) => v === null || v === undefined || isValidGtin(String(v)) || t('article.gtin_invalid'),
            })}
          />
          {gtinError ? <p className="text-xs text-destructive">{gtinError}</p> : null}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="article-unit">{t('article.unit')}</Label>
          <Controller
            control={control}
            name="unit"
            render={({ field }) => {
              const value = (field.value as string | undefined) ?? 'C62';
              const codes: string[] = UNIT_CODES.includes(value as (typeof UNIT_CODES)[number]) ? [...UNIT_CODES] : [value, ...UNIT_CODES];
              return (
                <Select value={value} onValueChange={field.onChange}>
                  <SelectTrigger id="article-unit">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {codes.map((c) => (
                      <SelectItem key={c} value={c}>
                        {t(`unit.${c}`, { defaultValue: c })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              );
            }}
          />
        </div>
        {sales ? (
          <div className="grid gap-1.5">
            <Label htmlFor="article-tax">{t('article.tax_code')}</Label>
            <Controller
              control={control}
              name="taxCode"
              render={({ field }) => (
                <Select value={(field.value as string | null | undefined) ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                  <SelectTrigger id="article-tax">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t('article.tax_code_none')}</SelectItem>
                    {taxCodes.map((c) => (
                      <SelectItem key={c['@id']} value={c['@id']}>
                        {c.code} · {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** Amount in euros as the user types it; reports cents (NaN while invalid, null when empty). */
function MoneyInput({ id, cents, onChange }: { id: string; cents: number | null | undefined; onChange: (v: number | null) => void }) {
  const { i18n } = useTranslation();
  const format = (c: number | null | undefined) =>
    c === null || c === undefined || !Number.isFinite(c) ? '' : (c / 100).toLocaleString(i18n.language, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
  const [text, setText] = useState(() => format(cents));
  // Follows the form when it loads the article; typing keeps the user's text.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync from the loaded record, not from typing
    setText((prev) => (parseMoney(prev) === cents ? prev : format(cents)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- format is stable per language
  }, [cents]);

  return (
    <Input
      id={id}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseMoney(e.target.value));
      }}
    />
  );
}
