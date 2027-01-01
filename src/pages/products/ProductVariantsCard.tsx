import { useTranslation } from 'react-i18next';
import { Layers, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';
import { createVariants } from '@/lib/articles';
import type { ProductJsonld } from '@/lib/catalog';
import { apiErrorText } from '@/lib/erpSettings';
import { formatMoney } from '@/lib/money';
import { useAttributeOptions, useProductAttributes } from '@/lib/productAttributes';
import type { Row } from '@/lib/refine';
import { useCapability } from '@/lib/sales';

type VariantRow = Pick<ProductJsonld, 'name' | 'sku' | 'gtin' | 'priceCents' | 'currency'> & { '@id': string; id: string };

const idOf = (iri: string) => iri.split('/').pop() ?? iri;

/**
 * Variants of an article (E5a): the live variants, and the matrix that adds
 * the missing combinations of the chosen axis options. A variant itself
 * shows where it belongs instead — variants have no variants.
 */
export function ProductVariantsCard({ product }: { product: Row<ProductJsonld> }) {
  const { t } = useTranslation();
  const { allowed: canManage } = useCapability('catalog.manage');
  const attributes = useProductAttributes().rows.filter((a) => a.isVariantAxis && !a.isArchived);
  const options = useAttributeOptions().rows.filter((o) => !o.isArchived);
  const [variants, setVariants] = useState<VariantRow[] | null>(null);
  const [parent, setParent] = useState<VariantRow | null>(null);
  const [chosen, setChosen] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (product.variantParent) {
      const r = await api.get<VariantRow>(product.variantParent.replace(/^\/v1/, ''));
      setParent(r.data);
      return;
    }
    const r = await api.get<{ member: VariantRow[] }>('/products', {
      params: { variantParent: product.id ?? idOf(product['@id']), itemsPerPage: 200, 'order[name]': 'asc' },
    });
    setVariants(r.data.member);
  }, [product]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; setState runs after the API await
    load().catch(() => setVariants([]));
  }, [load]);

  const combinations = useMemo(() => {
    const counts = Object.values(chosen).filter((l) => l.length > 0).map((l) => l.length);
    return counts.length === 0 ? 0 : counts.reduce((a, b) => a * b, 1);
  }, [chosen]);

  if (product.variantParent) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-4 text-sm">
          <Layers className="size-4 text-muted-foreground" />
          {t('variants.of')}{' '}
          {parent ? (
            <Link to={`/produkte/${parent.id}`} className="text-primary underline underline-offset-2">
              {parent.name}
            </Link>
          ) : (
            '…'
          )}
        </CardContent>
      </Card>
    );
  }

  const toggle = (attribute: string, option: string, on: boolean) =>
    setChosen((c) => {
      const list = c[attribute] ?? [];
      return { ...c, [attribute]: on ? [...list, option] : list.filter((o) => o !== option) };
    });

  const generate = async () => {
    setBusy(true);
    try {
      const axes = Object.entries(chosen)
        .filter(([, list]) => list.length > 0)
        .map(([attribute, list]) => ({ attribute, options: list }));
      const result = await createVariants(product['@id'], axes);
      toast.success(
        result.created.length > 0 ? t('variants.created', { count: result.created.length }) : t('variants.none_new', { count: result.existing }),
      );
      setChosen({});
      await load();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('variants.failed'));
    } finally {
      setBusy(false);
    }
  };

  const reason = !canManage ? t('variants.no_right') : combinations === 0 ? t('variants.choose') : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Layers className="size-4" />
          {t('variants.title')}
          {variants && variants.length > 0 ? <Badge variant="secondary">{variants.length}</Badge> : null}
        </CardTitle>
        <CardDescription>{t('variants.intro')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {variants && variants.length > 0 ? (
          <ul className="divide-y rounded-md border text-sm">
            {variants.map((v) => (
              <li key={v.id} className="flex items-center gap-3 px-3 py-2">
                <Link to={`/produkte/${v.id}`} className="flex-1 text-primary underline-offset-2 hover:underline">
                  {v.name}
                </Link>
                {v.sku ? <span className="font-mono text-xs text-muted-foreground">{v.sku}</span> : null}
                <span className="w-24 text-right tabular-nums text-muted-foreground">
                  {v.priceCents != null ? formatMoney(v.priceCents, (v.currency ?? 'EUR').toUpperCase()) : t('variants.parent_price')}
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {attributes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('variants.no_axes')}{' '}
            <Link to="/product-attributes" className="text-primary underline underline-offset-2">
              {t('variants.to_attributes')}
            </Link>
          </p>
        ) : (
          <div className="space-y-3">
            {attributes.map((a) => {
              const own = options.filter((o) => o.attribute === a['@id']);
              return (
                <fieldset key={a['@id']} className="space-y-1.5">
                  <legend className="text-sm font-medium">{a.name}</legend>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                    {own.map((o) => (
                      <label key={o['@id']} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={(chosen[a['@id']] ?? []).includes(o['@id'])}
                          onCheckedChange={(v) => toggle(a['@id'], o['@id'], v === true)}
                          disabled={!canManage}
                        />
                        {o.name}
                      </label>
                    ))}
                    {own.length === 0 ? <span className="text-sm text-muted-foreground">{t('variants.no_options')}</span> : null}
                  </div>
                </fieldset>
              );
            })}
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={generate} disabled={reason !== undefined || busy} title={reason}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {t('variants.generate', { count: combinations })}
              </Button>
              {reason ? <span className="text-sm text-muted-foreground">{reason}</span> : <span className="text-sm text-muted-foreground">{t('variants.existing_kept')}</span>}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
