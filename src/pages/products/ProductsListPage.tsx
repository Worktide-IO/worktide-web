import { useTable, type CrudFilter } from '@refinedev/core';
import { useLiveResource } from '@/lib/mercure';
import { useTranslation } from 'react-i18next';
import { ChevronRight, FolderPlus, Package, Plus, Search, Share2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { api } from '@/lib/api';
import type { Row } from '@/lib/refine';
import {
  PRODUCT_STATUS_BADGE,
  type ProductJsonld,
  type ProductStatus,
} from '@/lib/catalog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';

type P = Row<ProductJsonld>;

type FacetVal = { value: string; count: number };
interface FacetData {
  total: number;
  facets: {
    category: FacetVal[];
    status: FacetVal[];
    price: { min: number | null; max: number | null };
    inStock: number;
    attributes: Record<string, FacetVal[]>;
  };
}

const toggle = (arr: string[], v: string): string[] =>
  arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];

/**
 * Catalogue list with a faceted sidebar. Facets (category, status, price range,
 * in-stock, and every arbitrary key in Product.attributes) come from
 * GET /v1/product-facets with counts; selecting them narrows the server-side
 * paginated list via the API filters (?category[], ?priceCents[between], ?attr[…]).
 */
export function ProductsListPage() {
  useLiveResource('products');
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [selCategory, setSelCategory] = useState<string[]>([]);
  const [selStatus, setSelStatus] = useState<string[]>([]);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [selAttrs, setSelAttrs] = useState<Record<string, string[]>>({});
  const [showInactive, setShowInactive] = useState(false);
  const [facets, setFacets] = useState<FacetData | null>(null);

  useEffect(() => {
    document.title = `${t('product_list.title')} · Worktide`;
  }, [t]);

  const { tableQuery, setFilters, setCurrentPage, setPageSize, currentPage, pageSize } =
    useTable<P>({
      resource: 'products',
      // Variants are listed on their parent, not in the catalogue.
      filters: { permanent: [{ field: 'type', operator: 'eq', value: 'product' }, { field: 'variantParent', operator: 'null', value: true }] },
      sorters: {
        initial: [
          { field: 'position', order: 'asc' },
          { field: 'name', order: 'asc' },
        ],
      },
      pagination: { currentPage: 1, pageSize: 50 },
      syncWithLocation: true,
    });

  // Facet counts — reflect the workspace + type + current search (not the other
  // active selections). Re-fetched when the search changes.
  useEffect(() => {
    let cancelled = false;
    api
      .get('/product-facets', { params: search ? { name: search } : {} })
      .then((r) => {
        if (!cancelled) setFacets(r.data as FacetData);
      })
      .catch(() => {
        if (!cancelled) setFacets(null);
      });
    return () => {
      cancelled = true;
    };
  }, [search]);

  // Selections → server-side filters.
  const attrsKey = JSON.stringify(selAttrs);
  useEffect(() => {
    const filters: CrudFilter[] = [];
    if (search) filters.push({ field: 'name', operator: 'contains', value: search });
    if (selCategory.length) filters.push({ field: 'category', operator: 'eq', value: selCategory });
    // Status: an explicit facet selection wins; otherwise hide inactive
    // (myFactory has only InActive → stored as `deprecated`; no real EOL data)
    // by default unless the "show inactive" switch is on.
    if (selStatus.length) {
      filters.push({ field: 'status', operator: 'eq', value: selStatus });
    } else if (!showInactive) {
      filters.push({ field: 'status', operator: 'eq', value: 'active' });
    }
    if (inStockOnly) filters.push({ field: 'stockQty', operator: 'gt', value: 0 });

    const min = priceMin !== '' ? Math.round(Number(priceMin) * 100) : null;
    const max = priceMax !== '' ? Math.round(Number(priceMax) * 100) : null;
    if (min !== null || max !== null) {
      const lo = min ?? facets?.facets.price.min ?? 0;
      const hi = max ?? facets?.facets.price.max ?? Number.MAX_SAFE_INTEGER;
      filters.push({ field: 'priceCents', operator: 'between', value: [lo, hi] });
    }

    for (const [k, vals] of Object.entries(selAttrs)) {
      if (vals.length) filters.push({ field: `attr[${k}]`, operator: 'eq', value: vals });
    }

    setFilters(filters, 'replace');
    setCurrentPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, selCategory, selStatus, inStockOnly, priceMin, priceMax, attrsKey, showInactive]);

  const activeCount =
    selCategory.length +
    selStatus.length +
    (inStockOnly ? 1 : 0) +
    (priceMin !== '' || priceMax !== '' ? 1 : 0) +
    Object.values(selAttrs).reduce((n, v) => n + v.length, 0);

  const resetAll = () => {
    setSelCategory([]);
    setSelStatus([]);
    setInStockOnly(false);
    setPriceMin('');
    setPriceMax('');
    setSelAttrs({});
  };

  const rows = tableQuery.data?.data ?? [];
  const total = tableQuery.data?.total ?? 0;
  const currentWsIri = `/v1/workspaces/${localStorage.getItem('wt.workspace') ?? ''}`;

  const f = facets?.facets;
  const statusLabel = (v: string) => {
    const badge = PRODUCT_STATUS_BADGE[v as ProductStatus];
    return badge ? t(badge.label) : v;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-2xl">
            <Package className="size-6 text-muted-foreground" /> {t('product_list.title')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t('product_list.count', { count: total })}
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link to="/produkte/create?category=1">
              <FolderPlus className="size-4" /> {t('product_list.new_category')}
            </Link>
          </Button>
          <Button asChild>
            <Link to="/produkte/create">
              <Plus className="size-4" /> {t('product_list.new')}
            </Link>
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        {/* Facet sidebar */}
        <aside className="w-full shrink-0 lg:w-64">
          <Card>
            <CardHeader className="flex-row items-center justify-between pb-2">
              <span className="text-sm font-semibold">
                {t('product_list.facets')}
                {activeCount > 0 ? (
                  <Badge variant="secondary" className="ml-2 text-[10px]">
                    {t('product_list.facet_active', { count: activeCount })}
                  </Badge>
                ) : null}
              </span>
              {activeCount > 0 ? (
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={resetAll}>
                  <X className="size-3" /> {t('product_list.facet_reset')}
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-1 pb-3">
              <FacetGroup
                title={t('product_list.facet_category')}
                values={f?.category ?? []}
                selected={selCategory}
                onToggle={(v) => setSelCategory((s) => toggle(s, v))}
              />
              <FacetGroup
                title={t('product_list.facet_status')}
                values={f?.status ?? []}
                selected={selStatus}
                onToggle={(v) => setSelStatus((s) => toggle(s, v))}
                label={statusLabel}
              />

              {/* Price range */}
              <div className="border-t py-2">
                <div className="mb-1.5 text-xs font-medium text-muted-foreground">
                  {t('product_list.facet_price')}
                </div>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    inputMode="numeric"
                    placeholder={f?.price.min != null ? String(Math.floor(f.price.min / 100)) : t('product_list.price_from')}
                    value={priceMin}
                    onChange={(e) => setPriceMin(e.target.value)}
                    className="h-8"
                  />
                  <span className="text-muted-foreground">–</span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    placeholder={f?.price.max != null ? String(Math.ceil(f.price.max / 100)) : t('product_list.price_to')}
                    value={priceMax}
                    onChange={(e) => setPriceMax(e.target.value)}
                    className="h-8"
                  />
                </div>
              </div>

              {/* In stock */}
              <div className="flex items-center gap-2 border-t py-2">
                <Checkbox
                  id="facet-instock"
                  checked={inStockOnly}
                  onCheckedChange={(c) => setInStockOnly(c === true)}
                />
                <Label htmlFor="facet-instock" className="flex-1 cursor-pointer text-sm font-normal">
                  {t('product_list.facet_in_stock')}
                </Label>
                {f ? <span className="text-xs text-muted-foreground">{f.inStock}</span> : null}
              </div>

              {/* Dynamic attribute facets — arbitrary keys */}
              {Object.entries(f?.attributes ?? {}).map(([key, values]) => (
                <FacetGroup
                  key={key}
                  title={key}
                  values={values}
                  selected={selAttrs[key] ?? []}
                  onToggle={(v) =>
                    setSelAttrs((s) => ({ ...s, [key]: toggle(s[key] ?? [], v) }))
                  }
                />
              ))}
            </CardContent>
          </Card>
        </aside>

        {/* Product list */}
        <div className="min-w-0 flex-1 space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative min-w-[220px] max-w-md flex-1">
                  <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                  <Input
                    placeholder={t('product_list.search_name')}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-8"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="show-inactive"
                    checked={showInactive}
                    onCheckedChange={setShowInactive}
                  />
                  <Label
                    htmlFor="show-inactive"
                    className="cursor-pointer text-sm font-normal text-muted-foreground"
                  >
                    {t('product_list.show_inactive')}
                  </Label>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {tableQuery.isLoading ? (
                <div className="space-y-1 p-3">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <Skeleton key={i} className="h-9 w-full" />
                  ))}
                </div>
              ) : rows.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  {search || activeCount > 0
                    ? t('product_list.no_matches')
                    : t('product_list.empty')}
                </p>
              ) : (
                <div>
                  {rows.map((p) => {
                    const badge = PRODUCT_STATUS_BADGE[(p.status ?? 'active') as ProductStatus];
                    const ws = p.workspace as string | undefined;
                    const isShared = !!ws && ws !== currentWsIri;
                    return (
                      <div
                        key={p['@id']}
                        className="flex cursor-pointer items-center gap-2 border-b px-3 py-2 hover:bg-muted/50"
                        onClick={() => p.id && navigate(`/produkte/${p.id}`)}
                      >
                        <Package className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                        {p.category ? (
                          <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                            {p.category}
                          </span>
                        ) : null}
                        {badge ? (
                          <Badge variant={badge.variant} className="text-[10px] shrink-0">
                            {t(badge.label)}
                          </Badge>
                        ) : null}
                        {isShared ? <Share2 className="size-3 shrink-0 text-blue-500" /> : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {total > pageSize ? (
            <Pagination
              total={total}
              currentPage={currentPage}
              pageSize={pageSize}
              onCurrentPage={setCurrentPage}
              onPageSize={setPageSize}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function FacetGroup({
  title,
  values,
  selected,
  onToggle,
  label,
}: {
  title: string;
  values: FacetVal[];
  selected: string[];
  onToggle: (v: string) => void;
  label?: (v: string) => string;
}) {
  const [open, setOpen] = useState(true);
  if (values.length === 0 && selected.length === 0) return null;

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-t py-2">
      <CollapsibleTrigger className="flex w-full items-center gap-1 text-xs font-medium text-muted-foreground">
        <ChevronRight className={`size-3 transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className="flex-1 truncate text-left">{title}</span>
        {selected.length > 0 ? (
          <Badge variant="secondary" className="text-[10px]">
            {selected.length}
          </Badge>
        ) : null}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1.5 max-h-60 space-y-1 overflow-y-auto pr-1">
        {values.map((fv) => {
          const id = `f-${title}-${fv.value}`;
          return (
            <div key={fv.value} className="flex items-center gap-2">
              <Checkbox
                id={id}
                checked={selected.includes(fv.value)}
                onCheckedChange={() => onToggle(fv.value)}
              />
              <Label
                htmlFor={id}
                className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-sm font-normal"
              >
                <span className="min-w-0 truncate">{label ? label(fv.value) : fv.value}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{fv.count}</span>
              </Label>
            </div>
          );
        })}
      </CollapsibleContent>
    </Collapsible>
  );
}

function Pagination({
  total,
  currentPage,
  pageSize,
  onCurrentPage,
  onPageSize,
}: {
  total: number;
  currentPage: number;
  pageSize: number;
  onCurrentPage: (p: number) => void;
  onPageSize: (s: number) => void;
}) {
  const { t } = useTranslation();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const from = (currentPage - 1) * pageSize + 1;
  const to = Math.min(currentPage * pageSize, total);

  return (
    <div className="flex items-center justify-between px-1 text-sm text-muted-foreground">
      <span>{t('product_list.pagination_range', { from, to, total })}</span>
      <div className="flex items-center gap-2">
        <Select value={String(pageSize)} onValueChange={(v) => onPageSize(Number(v))}>
          <SelectTrigger className="w-24">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[25, 50, 100, 200].map((s) => (
              <SelectItem key={s} value={String(s)}>
                {t('product_list.per_page', { n: s })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="sm"
          disabled={currentPage <= 1}
          onClick={() => onCurrentPage(currentPage - 1)}
        >
          {t('product_list.prev')}
        </Button>
        <span>
          {currentPage} / {pageCount}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={currentPage >= pageCount}
          onClick={() => onCurrentPage(currentPage + 1)}
        >
          {t('product_list.next')}
        </Button>
      </div>
    </div>
  );
}
