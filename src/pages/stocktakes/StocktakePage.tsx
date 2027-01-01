import { useTranslation } from 'react-i18next';
import { ArrowLeft, Check, ClipboardList, Loader2, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { apiErrorText } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { useCapability } from '@/lib/sales';
import { formatQuantity, parseQuantity } from '@/lib/stock';
import {
  countLine,
  discardStocktake,
  fetchStocktake,
  fetchStocktakeLines,
  LINE_FILTERS,
  postStocktake,
  refreshStocktake,
  type LineFilter,
  type Stocktake,
  type StocktakeLine,
} from '@/lib/stocktake';

const PAGE_SIZE = 50;

/** /stocktakes/:id — count list of one warehouse; posting books the differences. */
export function StocktakePage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { allowed: canCount, isLoading: countLoading } = useCapability('inventory.book');
  const { allowed: canAdjust, isLoading: adjustLoading } = useCapability('inventory.adjust');
  const [head, setHead] = useState<Stocktake | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [lines, setLines] = useState<StocktakeLine[] | null>(null);
  const [total, setTotal] = useState(0);
  const [show, setShow] = useState<LineFilter>('all');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [posting, setPosting] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  // Bumped after posting: the same filter then shows booked instead of open differences.
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const h = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(h);
  }, [query]);

  const loadHead = useCallback(() => {
    fetchStocktake(id).then(setHead).catch(() => setNotFound(true));
  }, [id]);
  const loadLines = useCallback(() => {
    fetchStocktakeLines(id, show, debounced, page, PAGE_SIZE)
      .then((r) => {
        setLines(r.member);
        setTotal(r.totalItems);
      })
      .catch(() => setLines([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- generation only forces a reload
  }, [id, show, debounced, page, generation]);
  useEffect(loadHead, [loadHead]);
  useEffect(loadLines, [loadLines]);

  if (notFound) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">{t('stocktake.not_found')}</CardContent>
      </Card>
    );
  }
  if (head === null) return <Skeleton className="h-40" />;

  const draft = head.status === 'draft';
  const adjustBlocker = adjustLoading ? undefined : !canAdjust ? t('stocktake.no_right_post') : undefined;
  const countBlocker = countLoading ? undefined : !canCount ? t('stock.no_right') : undefined;

  const refresh = async () => {
    try {
      const r = await refreshStocktake(id);
      setHead(r);
      toast.success(r.added > 0 ? t('stocktake.refreshed', { count: r.added }) : t('stocktake.refreshed_none'));
      loadLines();
    } catch (e) {
      toast.error(apiErrorText(e) ?? t('stocktake.action_failed'));
    }
  };

  const discard = async () => {
    try {
      await discardStocktake(id);
      toast.success(t('stocktake.discarded'));
      navigate('/stocktakes');
    } catch (e) {
      toast.error(apiErrorText(e) ?? t('stocktake.action_failed'));
    }
  };

  return (
    <div className="space-y-4">
      <Link to="/stocktakes" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        {t('stocktake.title')}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl">
            <ClipboardList className="size-6 text-muted-foreground" />
            {t('stocktake.heading', { warehouse: head.warehouseName })}
            <Badge variant={draft ? 'default' : 'secondary'}>{t(`stocktake.status_${head.status}`)}</Badge>
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('stocktake.counted_of', { counted: head.counted, lines: head.lines })}
            {' · '}
            {t('stocktake.started_by', { date: formatDate(head.createdAt), name: head.createdBy ?? '–' })}
            {head.postedAt ? ` · ${t('stocktake.posted_by', { date: formatDate(head.countedOn), name: head.postedBy ?? '–' })}` : null}
          </p>
          {head.note ? <p className="mt-1 text-sm">{head.note}</p> : null}
        </div>
        {draft ? (
          <div className="flex flex-col items-end gap-1">
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" disabled={adjustBlocker !== undefined || adjustLoading} onClick={refresh}>
                <RefreshCw className="size-4" />
                {t('stocktake.refresh')}
              </Button>
              <Button variant="outline" disabled={adjustBlocker !== undefined || adjustLoading} onClick={() => setDiscarding(true)}>
                <Trash2 className="size-4" />
                {t('stocktake.discard')}
              </Button>
              <Button disabled={adjustBlocker !== undefined || adjustLoading || head.counted === 0 && head.lines === 0} onClick={() => setPosting(true)}>
                <Check className="size-4" />
                {t('stocktake.post')}
              </Button>
            </div>
            {adjustBlocker ? <p className="text-xs text-muted-foreground">{adjustBlocker}</p> : null}
          </div>
        ) : null}
      </div>

      {draft ? <p className="max-w-3xl text-sm text-muted-foreground">{t('stocktake.count_hint')}</p> : null}

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle className="sr-only">{t('stocktake.lines')}</CardTitle>
          <Tabs value={show} onValueChange={(v) => { setShow(v as LineFilter); setPage(1); }}>
            <TabsList>
              {LINE_FILTERS.filter((f) => draft || f !== 'moved').map((f) => (
                <TabsTrigger key={f} value={f}>
                  {t(`stocktake.show_${f}${!draft && f === 'differences' ? '_posted' : ''}`)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="relative w-72">
            <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input className="pl-8" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder={t('stocktake.search')} aria-label={t('stocktake.search')} />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {lines === null ? (
            <Skeleton className="m-6 h-24" />
          ) : lines.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">{head.lines === 0 ? t('stocktake.no_lines') : t('stocktake.nothing_found')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('stock.article')}</TableHead>
                  <TableHead className="text-right">{t('stocktake.expected')}</TableHead>
                  <TableHead className="text-right">{t('stocktake.current')}</TableHead>
                  <TableHead className="w-40 text-right">{t('stocktake.counted')}</TableHead>
                  <TableHead className="text-right">{draft ? t('stocktake.difference') : t('stocktake.booked')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      <Link to={`/produkte/${l.product.split('/').pop()}`} className="text-primary hover:underline">
                        {l.name}
                      </Link>
                      {l.sku ? <span className="ml-2 font-mono text-xs text-muted-foreground">{l.sku}</span> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatQuantity(l.expected)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQuantity(l.current)}
                      {draft && l.current !== l.expected ? <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">({t('stocktake.moved')})</span> : null}
                    </TableCell>
                    <TableCell className="text-right">
                      {draft ? (
                        <CountInput line={l} disabledReason={countBlocker} onSaved={() => { loadLines(); loadHead(); }} />
                      ) : (
                        <span className="tabular-nums">{l.counted === null ? '–' : formatQuantity(l.counted)}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <Difference value={l.difference} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {total > PAGE_SIZE ? (
            <div className="flex items-center justify-end gap-2 border-t px-4 py-2 text-sm">
              {t('stock.page', { page, pages: Math.ceil(total / PAGE_SIZE) })}
              <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
                {t('stock.prev')}
              </Button>
              <Button size="sm" variant="outline" disabled={page * PAGE_SIZE >= total} onClick={() => setPage((p) => p + 1)}>
                {t('stock.next')}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <PostDialog
        open={posting}
        onOpenChange={setPosting}
        head={head}
        onPosted={(s) => {
          setHead(s);
          setShow('differences');
          setPage(1);
          setGeneration((g) => g + 1);
        }}
      />
      <AlertDialog open={discarding} onOpenChange={setDiscarding}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('stocktake.discard_title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('stocktake.discard_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={discard}>{t('stocktake.discard')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Difference({ value }: { value: string | null }) {
  if (value === null) return <span className="text-muted-foreground">–</span>;
  const n = Number(value);
  if (n === 0) return <span className="text-muted-foreground">0</span>;
  return <span className={n < 0 ? 'text-destructive' : 'text-emerald-700 dark:text-emerald-400'}>{n > 0 ? '+' : ''}{formatQuantity(value)}</span>;
}

/** Saves on Enter or leaving the field; empty clears the count. */
function CountInput({ line, disabledReason, onSaved }: { line: StocktakeLine; disabledReason?: string; onSaved: () => void }) {
  const { t } = useTranslation();
  const initial = line.counted === null ? '' : formatQuantity(line.counted);
  const [value, setValue] = useState(initial);
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle');
  const saved = useRef(initial);

  const save = async () => {
    const raw = value.trim();
    if (raw === saved.current) return;
    const parsed = raw === '' ? null : parseQuantity(raw);
    if (raw !== '' && (parsed === null || parsed.startsWith('-'))) {
      setState('error');
      return;
    }
    setState('saving');
    try {
      await countLine(line.id, parsed);
      saved.current = raw;
      setState('idle');
      onSaved();
    } catch (e) {
      setState('error');
      toast.error(apiErrorText(e) ?? t('stocktake.count_failed'));
    }
  };

  return (
    <div className="flex items-center justify-end gap-1">
      {state === 'saving' ? <Loader2 className="size-3 animate-spin text-muted-foreground" /> : null}
      <Input
        className={`h-8 w-28 text-right tabular-nums ${state === 'error' ? 'border-destructive' : ''}`}
        inputMode="decimal"
        value={value}
        disabled={disabledReason !== undefined}
        title={disabledReason}
        aria-label={t('stocktake.counted_for', { name: line.name })}
        aria-invalid={state === 'error'}
        onChange={(e) => {
          setValue(e.target.value);
          if (state === 'error') setState('idle');
        }}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </div>
  );
}

function PostDialog({ open, onOpenChange, head, onPosted }: { open: boolean; onOpenChange: (o: boolean) => void; head: Stocktake; onPosted: (s: Stocktake) => void }) {
  const { t } = useTranslation();
  const [day, setDay] = useState(() => new Date().toLocaleDateString('sv-SE'));
  const [zero, setZero] = useState(false);
  const [busy, setBusy] = useState(false);
  const uncounted = head.lines - head.counted;
  const nothing = head.counted === 0 && !zero;

  const post = async () => {
    setBusy(true);
    try {
      const r = await postStocktake(head.id, day, zero);
      toast.success(t('stocktake.posted_toast', { count: r.movements }));
      onOpenChange(false);
      onPosted(r);
    } catch (e) {
      toast.error(apiErrorText(e) ?? t('stocktake.action_failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('stocktake.post_title')}</DialogTitle>
          <DialogDescription>{t('stocktake.post_text')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="stocktake-day">{t('stocktake.counted_on')}</Label>
            <Input id="stocktake-day" type="date" value={day} max={new Date().toLocaleDateString('sv-SE')} onChange={(e) => setDay(e.target.value)} />
          </div>
          {uncounted > 0 ? (
            <div className="flex items-start gap-2">
              <Checkbox id="stocktake-zero" checked={zero} onCheckedChange={(v) => setZero(v === true)} />
              <Label htmlFor="stocktake-zero" className="font-normal leading-snug">
                {t('stocktake.uncounted_zero', { count: uncounted })}
              </Label>
            </div>
          ) : null}
          {uncounted > 0 && !zero ? <p className="text-xs text-muted-foreground">{t('stocktake.uncounted_stay', { count: uncounted })}</p> : null}
          {nothing ? <p className="text-xs text-destructive">{t('stocktake.nothing_counted')}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('action.cancel')}
          </Button>
          <Button disabled={busy || nothing || !day} title={nothing ? t('stocktake.nothing_counted') : undefined} onClick={post}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('stocktake.post')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
