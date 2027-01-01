import { useTranslation } from 'react-i18next';
import { Check, EyeOff, Landmark, Loader2, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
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
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import { apiErrorText, useWorkspaceList } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { formatMoney } from '@/lib/money';
import {
  bookBankTransaction,
  deleteBankStatement,
  fetchBankSuggestions,
  ignoreBankTransaction,
  importBankStatement,
  type BankStatement,
  type BankSuggestion,
  type BankTransaction,
} from '@/lib/payments';
import { useCapability } from '@/lib/sales';

import { RecordPaymentDialog } from './RecordPaymentDialog';

type Item = { transaction: BankTransaction; suggestion: BankSuggestion | null };

const CONFIDENCE_BADGE: Record<BankSuggestion['confidence'], 'default' | 'secondary' | 'outline'> = {
  high: 'default',
  medium: 'secondary',
  low: 'outline',
};

/**
 * Bankumsätze (E4b): import camt files from the bank, book each credit as a
 * payment — usually by taking the suggestion — and set aside what is no
 * customer payment (fees, supplier payments).
 */
export function BankTransactionsPage() {
  const { t } = useTranslation();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('payments');
  const { allowed, isLoading: rightsLoading } = useCapability('payment.manage');
  const ready = on && allowed;

  const [items, setItems] = useState<Item[] | null>(null);
  const [done, setDone] = useState<{ booked: BankTransaction[]; ignored: BankTransaction[] } | null>(null);
  const statements = useWorkspaceList<BankStatement & { '@type': string }>('bank_statements', ready);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [booking, setBooking] = useState<Item | null>(null);
  const [deleting, setDeleting] = useState<BankStatement | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const ws = readAuth(WORKSPACE_STORAGE_KEY);
    const list = (params: Record<string, string>) =>
      api
        .get<{ member: BankTransaction[] }>('/bank_transactions', { params: { workspace: ws, itemsPerPage: '200', ...params } })
        .then((r) => r.data.member);
    const [open, booked, ignored] = await Promise.all([fetchBankSuggestions(), list({ 'exists[payment]': 'true' }), list({ ignored: 'true' })]);
    setItems(open);
    setDone({ booked, ignored });
  }, []);

  useEffect(() => {
    document.title = `${t('bank.title')} · Worktide`;
  }, [t]);

  useEffect(() => {
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; setState runs after the API await, not synchronously in the effect body
    load().catch((err) => toast.error(apiErrorText(err) ?? t('bank.load_failed')));
  }, [ready, load, t]);

  const refresh = () => {
    statements.refresh();
    load().catch(() => undefined);
  };

  if (!modulesLoading && !on) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {t('payments.no_module')}{' '}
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

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const r = await importBankStatement(file);
        if (!r.created) toast.info(t('bank.already_imported', { file: file.name }));
        else toast.success(t('bank.imported', { count: r.imported, duplicates: r.duplicates }));
      }
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('bank.import_failed'));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
      refresh();
    }
  };

  /** One click for a suggestion that leaves nothing to decide. */
  const accept = async (item: Item) => {
    if (!item.suggestion) return;
    setBusy(item.transaction.id);
    try {
      await bookBankTransaction(item.transaction.id, {
        customer: item.suggestion.customer ? `/v1/customers/${item.suggestion.customer.id}` : null,
        allocations: item.suggestion.allocations.map((a) => ({ document: a.document, amountMinor: a.amountMinor })),
      });
      toast.success(t('bank.booked'));
      refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('bank.book_failed'));
    } finally {
      setBusy(null);
    }
  };

  const setIgnored = async (tx: BankTransaction, ignored: boolean) => {
    setBusy(tx.id);
    try {
      await ignoreBankTransaction(tx.id, ignored);
      refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('bank.book_failed'));
    } finally {
      setBusy(null);
    }
  };

  const removeStatement = async () => {
    if (!deleting) return;
    try {
      await deleteBankStatement(deleting.id);
      toast.success(t('bank.statement_deleted'));
      refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('payments.delete_failed'));
    } finally {
      setDeleting(null);
    }
  };

  const loading = items === null || rightsLoading || modulesLoading;
  const stmtRows = statements.rows as unknown as BankStatement[];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl">
            <Landmark className="size-6 text-muted-foreground" />
            {t('bank.title')}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('bank.intro')}</p>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".xml,.zip,.camt,application/xml,application/zip"
          multiple
          className="hidden"
          onChange={(e) => void upload(e.target.files)}
        />
        <Button onClick={() => fileInput.current?.click()} disabled={uploading}>
          {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
          {t('bank.import')}
        </Button>
      </div>

      <Tabs defaultValue="open">
        <TabsList>
          <TabsTrigger value="open">{t('bank.tab_open', { count: items?.length ?? 0 })}</TabsTrigger>
          <TabsTrigger value="booked">{t('bank.tab_booked')}</TabsTrigger>
          <TabsTrigger value="ignored">{t('bank.tab_ignored')}</TabsTrigger>
          <TabsTrigger value="statements">{t('bank.tab_statements')}</TabsTrigger>
        </TabsList>

        <TabsContent value="open">
          <Card>
            <CardContent className="p-0">
              {loading ? (
                <Skeleton className="m-4 h-40" />
              ) : items.length === 0 ? (
                <p className="p-6 text-sm text-muted-foreground">{stmtRows.length === 0 ? t('bank.empty_first') : t('bank.empty_open')}</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-24">{t('bank.col_date')}</TableHead>
                      <TableHead>{t('bank.col_counterparty')}</TableHead>
                      <TableHead className="w-32 text-right">{t('bank.col_amount')}</TableHead>
                      <TableHead>{t('bank.col_suggestion')}</TableHead>
                      <TableHead className="w-48" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item) => {
                      const tx = item.transaction;
                      const s = item.suggestion;
                      return (
                        <TableRow key={tx.id}>
                          <TableCell className="align-top">{formatDate(tx.bookingDate)}</TableCell>
                          <TableCell className="align-top">
                            <span className="font-medium">{tx.counterpartyName ?? '—'}</span>
                            <span className="block max-w-md truncate text-xs text-muted-foreground" title={tx.remittance ?? undefined}>
                              {tx.remittance ?? tx.reference ?? ''}
                            </span>
                          </TableCell>
                          <TableCell className={`align-top text-right tabular-nums ${tx.amountMinor < 0 ? 'text-destructive' : ''}`}>
                            {formatMoney(tx.amountMinor, tx.currency)}
                          </TableCell>
                          <TableCell className="align-top text-xs">
                            {s ? (
                              <div className="space-y-1">
                                <Badge variant={CONFIDENCE_BADGE[s.confidence]} title={t(`bank.reason_${s.reason}`)}>
                                  {t(`bank.confidence_${s.confidence}`)}
                                </Badge>
                                <div>
                                  {s.customer ? <span className="mr-1">{s.customer.name}:</span> : null}
                                  {s.allocations.map((a) => (
                                    <span key={a.document} className="mr-2 whitespace-nowrap">
                                      <span className="font-mono">{a.number}</span>{' '}
                                      <span className="tabular-nums text-muted-foreground">{formatMoney(a.amountMinor, tx.currency)}</span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <span className="text-muted-foreground">{tx.amountMinor < 0 ? t('bank.no_suggestion_debit') : t('bank.no_suggestion')}</span>
                            )}
                          </TableCell>
                          <TableCell className="align-top">
                            <div className="flex justify-end gap-1">
                              {s ? (
                                <Button size="sm" onClick={() => void accept(item)} disabled={busy === tx.id}>
                                  <Check className="size-4" />
                                  {t('bank.accept')}
                                </Button>
                              ) : null}
                              <Button size="sm" variant="outline" onClick={() => setBooking(item)} disabled={busy === tx.id}>
                                {t('bank.book')}
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => void setIgnored(tx, true)}
                                disabled={busy === tx.id}
                                aria-label={t('bank.ignore')}
                                title={t('bank.ignore')}
                              >
                                <EyeOff className="size-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="booked">
          <Card>
            <CardContent className="p-0">
              <DoneTable rows={done?.booked} empty={t('bank.empty_booked')} render={(tx) => (
                <span className="text-xs">
                  {(tx.paymentDocuments ?? []).length === 0 ? (
                    <Link to="/payments" className="text-muted-foreground hover:underline">
                      {t('bank.booked_unallocated')}
                    </Link>
                  ) : (
                    (tx.paymentDocuments ?? []).map((d) => (
                      <Link key={d.document} to={`/sales-documents/${d.document.split('/').pop()}`} className="mr-2 font-mono hover:underline">
                        {d.number}
                      </Link>
                    ))
                  )}
                </span>
              )} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ignored">
          <Card>
            <CardContent className="p-0">
              <DoneTable rows={done?.ignored} empty={t('bank.empty_ignored')} render={(tx) => (
                <Button size="sm" variant="ghost" onClick={() => void setIgnored(tx, false)} disabled={busy === tx.id}>
                  <RotateCcw className="size-4" />
                  {t('bank.unignore')}
                </Button>
              )} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="statements">
          <Card>
            <CardContent className="p-0">
              {statements.isLoading ? (
                <Skeleton className="m-4 h-24" />
              ) : stmtRows.length === 0 ? (
                <p className="p-6 text-sm text-muted-foreground">{t('bank.empty_first')}</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('bank.col_file')}</TableHead>
                      <TableHead>{t('bank.col_account')}</TableHead>
                      <TableHead>{t('bank.col_period')}</TableHead>
                      <TableHead className="text-right">{t('bank.col_count')}</TableHead>
                      <TableHead>{t('bank.col_imported')}</TableHead>
                      <TableHead className="w-12" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stmtRows.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>
                          {s.fileName}
                          <span className="block text-xs text-muted-foreground">{s.format}</span>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{s.accountIban ?? '—'}</TableCell>
                        <TableCell className="text-xs">
                          {s.fromDate ? formatDate(s.fromDate) : '—'}
                          {s.toDate && s.toDate !== s.fromDate ? ` – ${formatDate(s.toDate)}` : ''}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {s.transactionCount}
                          {s.duplicateCount > 0 ? (
                            <span className="block text-xs text-muted-foreground">{t('bank.duplicates', { count: s.duplicateCount })}</span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-xs">
                          {formatDate(s.createdAt)}
                          {s.createdByName ? <span className="block text-muted-foreground">{s.createdByName}</span> : null}
                        </TableCell>
                        <TableCell>
                          <Button variant="ghost" size="icon" onClick={() => setDeleting(s)} aria-label={t('bank.delete_statement')} title={t('bank.delete_statement')}>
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
        </TabsContent>
      </Tabs>

      <RecordPaymentDialog
        open={booking !== null}
        onOpenChange={(o) => !o && setBooking(null)}
        onDone={refresh}
        transaction={booking?.transaction}
        suggestion={booking?.suggestion}
      />

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('bank.delete_statement_title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('bank.delete_statement_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={removeStatement}>{t('bank.delete_statement')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DoneTable({ rows, empty, render }: { rows: BankTransaction[] | undefined; empty: string; render: (tx: BankTransaction) => React.ReactNode }) {
  const { t } = useTranslation();
  if (!rows) return <Skeleton className="m-4 h-24" />;
  if (rows.length === 0) return <p className="p-6 text-sm text-muted-foreground">{empty}</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-24">{t('bank.col_date')}</TableHead>
          <TableHead>{t('bank.col_counterparty')}</TableHead>
          <TableHead className="w-32 text-right">{t('bank.col_amount')}</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((tx) => (
          <TableRow key={tx.id}>
            <TableCell>{formatDate(tx.bookingDate)}</TableCell>
            <TableCell>
              {tx.counterpartyName ?? '—'}
              <span className="block max-w-md truncate text-xs text-muted-foreground">{tx.remittance ?? ''}</span>
            </TableCell>
            <TableCell className={`text-right tabular-nums ${tx.amountMinor < 0 ? 'text-destructive' : ''}`}>{formatMoney(tx.amountMinor, tx.currency)}</TableCell>
            <TableCell>{render(tx)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
