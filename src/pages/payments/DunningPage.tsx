import { useTranslation } from 'react-i18next';
import { FilePen, Loader2, MailWarning, Pencil, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  createDunningNotices,
  fetchDunningLevels,
  fetchDunningProposals,
  saveDunningLevel,
  type DunningLevel,
  type DunningLevelInput,
  type DunningProposal,
  type DunningResult,
} from '@/lib/dunning';
import { apiErrorText } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { formatMoney } from '@/lib/money';
import { minorToInput, parseSignedMinor } from '@/lib/payments';
import { idOf, useCapability } from '@/lib/sales';

/**
 * Mahnwesen (E4c): which overdue invoices are due for their next dunning
 * level today, one click to draft or post the notices, and the levels
 * themselves — deadlines, fees and texts.
 */
export function DunningPage() {
  const { t } = useTranslation();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('payments') && isEnabled('sales');
  const { allowed, isLoading: rightsLoading } = useCapability('payment.manage');
  const ready = on && allowed;

  const [proposals, setProposals] = useState<DunningProposal[] | null>(null);
  const [levels, setLevels] = useState<DunningLevel[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState<'draft' | 'post' | null>(null);
  const [failures, setFailures] = useState<{ number: string; error: string }[]>([]);
  const [editing, setEditing] = useState<DunningLevel | 'new' | null>(null);

  const load = useCallback(async () => {
    const [p, l] = await Promise.all([fetchDunningProposals(), fetchDunningLevels()]);
    setProposals(p);
    setLevels(l);
    // Preselect what has no draft yet: the usual run takes them all.
    setSelected(new Set(p.filter((x) => x.draft === null).map((x) => x.invoice['@id'])));
  }, []);

  useEffect(() => {
    document.title = `${t('dunning.title')} · Worktide`;
  }, [t]);

  useEffect(() => {
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; setState runs after the API await, not synchronously in the effect body
    load().catch((err) => toast.error(apiErrorText(err) ?? t('dunning.load_failed')));
  }, [ready, load, t]);

  if (!modulesLoading && !on) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {t('dunning.no_module')}{' '}
          <Link to="/modules" className="text-primary underline underline-offset-2">
            {t('erp_settings.to_modules')}
          </Link>
        </CardContent>
      </Card>
    );
  }
  if (!rightsLoading && !allowed) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">{t('payments.no_right')}</CardContent>
      </Card>
    );
  }

  const selectable = (proposals ?? []).filter((p) => p.draft === null);
  const allSelected = selectable.length > 0 && selectable.every((p) => selected.has(p.invoice['@id']));
  const toggle = (iri: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(iri)) next.delete(iri);
      else next.add(iri);
      return next;
    });

  const run = async (post: boolean) => {
    setRunning(post ? 'post' : 'draft');
    setFailures([]);
    try {
      const r = await createDunningNotices([...selected], post);
      const numberOf = (iri: string) => proposals?.find((p) => p.invoice['@id'] === iri || p.invoice.id === idOf(iri))?.invoice.number ?? '—';
      const failed = r.results.filter((x: DunningResult) => x.error).map((x) => ({ number: numberOf(x.invoice), error: x.error ?? '' }));
      setFailures(failed);
      if (r.created > 0) toast.success(t(post ? 'dunning.posted' : 'dunning.drafted', { count: r.created }));
      if (failed.length > 0) toast.error(t('dunning.some_failed', { count: failed.length }));
      await load();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('dunning.run_failed'));
    } finally {
      setRunning(null);
    }
  };

  const nothingSelected = selected.size === 0;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-2xl">
          <MailWarning className="size-6 text-muted-foreground" />
          {t('dunning.title')}
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('dunning.intro')}</p>
      </div>

      <Tabs defaultValue="proposals">
        <TabsList>
          <TabsTrigger value="proposals">
            {t('dunning.tab_proposals')}
            {proposals && proposals.length > 0 ? (
              <Badge variant="secondary" className="ml-1.5">
                {proposals.length}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="levels">{t('dunning.tab_levels')}</TabsTrigger>
        </TabsList>

        <TabsContent value="proposals" className="space-y-3">
          {proposals === null ? (
            <Skeleton className="h-40" />
          ) : proposals.length === 0 ? (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">{t('dunning.nothing_due')}</CardContent>
            </Card>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => run(true)} disabled={nothingSelected || running !== null} title={nothingSelected ? t('dunning.select_first') : undefined}>
                  {running === 'post' ? <Loader2 className="size-4 animate-spin" /> : <MailWarning className="size-4" />}
                  {t('dunning.create_post', { count: selected.size })}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => run(false)}
                  disabled={nothingSelected || running !== null}
                  title={nothingSelected ? t('dunning.select_first') : undefined}
                >
                  {running === 'draft' ? <Loader2 className="size-4 animate-spin" /> : <FilePen className="size-4" />}
                  {t('dunning.create_draft', { count: selected.size })}
                </Button>
                {nothingSelected ? <span className="text-sm text-muted-foreground">{t('dunning.select_first')}</span> : null}
              </div>

              {failures.length > 0 ? (
                <Card className="border-destructive/50">
                  <CardContent className="space-y-1 py-3 text-sm">
                    {failures.map((f) => (
                      <p key={f.number + f.error}>
                        <span className="font-medium">{f.number}:</span> {f.error}
                      </p>
                    ))}
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <Checkbox
                          checked={allSelected}
                          disabled={selectable.length === 0}
                          onCheckedChange={(v) => setSelected(v ? new Set(selectable.map((p) => p.invoice['@id'])) : new Set())}
                          aria-label={t('dunning.select_all')}
                        />
                      </TableHead>
                      <TableHead>{t('payments.col_document')}</TableHead>
                      <TableHead>{t('payments.col_customer')}</TableHead>
                      <TableHead>{t('payments.col_due')}</TableHead>
                      <TableHead className="text-right">{t('payments.col_open')}</TableHead>
                      <TableHead>{t('dunning.col_next')}</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {proposals.map((p) => (
                      <TableRow key={p.invoice.id}>
                        <TableCell>
                          <Checkbox
                            checked={selected.has(p.invoice['@id'])}
                            disabled={p.draft !== null}
                            title={p.draft !== null ? t('dunning.has_draft') : undefined}
                            onCheckedChange={() => toggle(p.invoice['@id'])}
                            aria-label={t('dunning.select', { number: p.invoice.number })}
                          />
                        </TableCell>
                        <TableCell>
                          <Link to={`/sales-documents/${p.invoice.id}`} className="font-medium text-primary underline-offset-2 hover:underline">
                            {p.invoice.number}
                          </Link>
                          {p.invoice.dunnedLevel > 0 && p.invoice.dunnedOn ? (
                            <div className="text-xs text-muted-foreground">
                              {t('dunning.last_notice', { level: p.invoice.dunnedLevel, date: formatDate(p.invoice.dunnedOn) })}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell>{p.customer?.name ?? '—'}</TableCell>
                        <TableCell>
                          {p.invoice.dueDate ? formatDate(p.invoice.dueDate) : '—'}
                          <div className="text-xs text-destructive">{t('dunning.days_overdue', { count: p.daysOverdue })}</div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatMoney(p.invoice.openMinor, p.invoice.currency)}</TableCell>
                        <TableCell>
                          {p.level.name}
                          {p.level.feeMinor > 0 ? (
                            <div className="text-xs text-muted-foreground">{t('dunning.plus_fee', { amount: formatMoney(p.level.feeMinor, p.invoice.currency) })}</div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right">
                          {p.draft ? (
                            <Button asChild variant="outline" size="sm">
                              <Link to={`/sales-documents/${idOf(p.draft)}`}>
                                <FilePen className="size-4" />
                                {t('dunning.open_draft')}
                              </Link>
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            </>
          )}
        </TabsContent>

        <TabsContent value="levels" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="max-w-3xl text-sm text-muted-foreground">{t('dunning.levels_intro')}</p>
            <Button variant="outline" onClick={() => setEditing('new')} disabled={levels === null || levels.length >= 9}>
              <Plus className="size-4" />
              {t('dunning.add_level')}
            </Button>
          </div>
          {levels === null ? (
            <Skeleton className="h-32" />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-16">{t('dunning.col_level')}</TableHead>
                    <TableHead>{t('dunning.col_name')}</TableHead>
                    <TableHead>{t('dunning.col_after')}</TableHead>
                    <TableHead className="text-right">{t('dunning.col_fee')}</TableHead>
                    <TableHead>{t('dunning.col_deadline')}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {levels.map((l) => (
                    <TableRow key={l.id} className={l.active ? undefined : 'text-muted-foreground'}>
                      <TableCell className="tabular-nums">{l.level}</TableCell>
                      <TableCell>
                        {l.name}
                        {!l.active ? (
                          <Badge variant="outline" className="ml-2">
                            {t('dunning.inactive')}
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell>{t(l.level === 1 ? 'dunning.after_due' : 'dunning.after_previous', { count: l.daysAfter })}</TableCell>
                      <TableCell className="text-right tabular-nums">{l.feeMinor > 0 ? minorToInput(l.feeMinor, 'de-DE') : '—'}</TableCell>
                      <TableCell>{t('dunning.days', { count: l.paymentDays })}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="icon" className="size-8" onClick={() => setEditing(l)} aria-label={t('dunning.edit_level', { name: l.name })}>
                          <Pencil className="size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {editing !== null ? (
        <LevelDialog
          level={editing === 'new' ? null : editing}
          nextLevel={Math.max(0, ...(levels ?? []).map((l) => l.level)) + 1}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load().catch(() => undefined);
          }}
        />
      ) : null}
    </div>
  );
}

function LevelDialog({ level, nextLevel, onClose, onSaved }: { level: DunningLevel | null; nextLevel: number; onClose: () => void; onSaved: () => void }) {
  const { t, i18n } = useTranslation();
  const [name, setName] = useState(level?.name ?? '');
  const [daysAfter, setDaysAfter] = useState(String(level?.daysAfter ?? 7));
  const [fee, setFee] = useState(level ? minorToInput(level.feeMinor, i18n.language) : '0');
  const [paymentDays, setPaymentDays] = useState(String(level?.paymentDays ?? 7));
  const [introText, setIntroText] = useState(level?.introText ?? '');
  const [active, setActive] = useState(level?.active ?? true);
  const [saving, setSaving] = useState(false);

  const feeMinor = parseSignedMinor(fee);
  const number = level?.level ?? nextLevel;
  const invalid =
    name.trim() === '' || introText.trim() === '' || feeMinor === null || feeMinor < 0 || !/^\d{1,3}$/.test(daysAfter) || !/^\d{1,2}$/.test(paymentDays) || Number(paymentDays) < 1;

  const save = async () => {
    if (invalid || feeMinor === null) return;
    setSaving(true);
    const input: DunningLevelInput = {
      level: number,
      name: name.trim(),
      daysAfter: Number(daysAfter),
      feeMinor,
      paymentDays: Number(paymentDays),
      introText,
      active,
    };
    try {
      await saveDunningLevel(level?.id ?? null, input);
      toast.success(t('dunning.level_saved'));
      onSaved();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('dunning.level_save_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{level ? t('dunning.edit_level', { name: level.name }) : t('dunning.new_level', { level: number })}</DialogTitle>
          <DialogDescription>{t('dunning.level_help')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="dl-name">{t('dunning.col_name')}</Label>
            <Input id="dl-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-3 items-end gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="dl-after">{t(number === 1 ? 'dunning.field_after_due' : 'dunning.field_after_previous')}</Label>
              <Input id="dl-after" inputMode="numeric" value={daysAfter} onChange={(e) => setDaysAfter(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="dl-fee">{t('dunning.col_fee')}</Label>
              <Input id="dl-fee" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} aria-invalid={feeMinor === null || feeMinor < 0} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="dl-days">{t('dunning.field_deadline')}</Label>
              <Input id="dl-days" inputMode="numeric" value={paymentDays} onChange={(e) => setPaymentDays(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="dl-text">{t('dunning.field_text')}</Label>
            <Textarea id="dl-text" rows={6} value={introText} onChange={(e) => setIntroText(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t('dunning.placeholders')}</p>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="dl-active" checked={active} onCheckedChange={setActive} />
            <Label htmlFor="dl-active">{t('dunning.field_active')}</Label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={save} disabled={invalid || saving} title={invalid ? t('dunning.fill_all') : undefined}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('action.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
