import { useTranslation } from 'react-i18next';
import { Plus, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { formatMoney } from '@/lib/money';
import {
  BUCKETS,
  daysOverdue,
  fetchOpenDocuments,
  fetchOpenItemsSummary,
  PAYMENT_STATE_BADGE,
  paymentState,
  type OpenItemsSummary,
} from '@/lib/payments';
import { useCapability, type SalesDocumentJsonld } from '@/lib/sales';

import { RecordPaymentDialog } from './RecordPaymentDialog';

/**
 * Offene Posten (module payments): what customers still owe, how old it is,
 * and who owes the most overdue. A payment is recorded right from the row.
 */
export function OpenItemsPage() {
  const { t } = useTranslation();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('payments');
  const { allowed, isLoading: rightsLoading } = useCapability('payment.manage');
  const [summary, setSummary] = useState<OpenItemsSummary | null>(null);
  const [docs, setDocs] = useState<SalesDocumentJsonld[] | null>(null);
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [paying, setPaying] = useState<SalesDocumentJsonld | null | undefined>(undefined);

  useEffect(() => {
    document.title = `${t('payments.open_title')} · Worktide`;
  }, [t]);

  const load = useCallback(() => {
    if (!on || !allowed) return;
    fetchOpenItemsSummary().then(setSummary).catch(() => setSummary(null));
    fetchOpenDocuments(customer ? `/v1/customers/${customer.id}` : null)
      .then(setDocs)
      .catch(() => setDocs([]));
  }, [on, allowed, customer]);

  useEffect(load, [load]);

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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl">
            <Wallet className="size-6 text-muted-foreground" />
            {t('payments.open_title')}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('payments.open_intro')}</p>
        </div>
        <Button onClick={() => setPaying(null)}>
          <Plus className="size-4" />
          {t('payments.record')}
        </Button>
      </div>

      {summary === null ? (
        <Skeleton className="h-28" />
      ) : summary.currencies.length === 0 ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">{t('payments.nothing_open')}</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {summary.currencies.map((c) => (
            <Card key={c.currency}>
              <CardHeader className="pb-2">
                <CardDescription>{t('payments.total_open', { count: c.count })}</CardDescription>
                <CardTitle className="text-2xl tabular-nums">{formatMoney(c.openMinor, c.currency)}</CardTitle>
                {c.overdueMinor !== 0 ? (
                  <p className="text-sm text-destructive">{t('payments.overdue_amount', { amount: formatMoney(c.overdueMinor, c.currency) })}</p>
                ) : null}
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-5 gap-2 text-xs">
                  {BUCKETS.map((b) => (
                    <div key={b}>
                      <dt className="text-muted-foreground">{t(`payments.bucket_${b}`)}</dt>
                      <dd className="tabular-nums">{formatMoney(c.buckets[b], c.currency)}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {summary && summary.unallocated.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {summary.unallocated.map((u) => t('payments.unallocated_hint', { count: u.count, amount: formatMoney(u.amountMinor, u.currency) })).join(' · ')}{' '}
          <Link to="/payments" className="text-primary underline underline-offset-2">
            {t('payments.to_payments')}
          </Link>
        </p>
      ) : null}

      {summary && summary.customers.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('payments.by_customer')}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('payments.customer')}</TableHead>
                  <TableHead className="w-24 text-right">{t('payments.col_count')}</TableHead>
                  <TableHead className="w-36 text-right">{t('payments.col_open')}</TableHead>
                  <TableHead className="w-36 text-right">{t('payments.col_overdue')}</TableHead>
                  <TableHead className="w-32">{t('payments.col_oldest_due')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.customers.map((c) => (
                  <TableRow
                    key={`${c.customer?.id ?? '-'}-${c.currency}`}
                    className="cursor-pointer"
                    data-state={customer?.id === c.customer?.id ? 'selected' : undefined}
                    onClick={() => setCustomer(customer?.id === c.customer?.id ? null : c.customer)}
                  >
                    <TableCell>
                      <button type="button" className="text-left hover:underline" aria-pressed={customer?.id === c.customer?.id}>
                        {c.customer?.name ?? t('payments.no_customer')}
                      </button>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{c.count}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(c.openMinor, c.currency)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${c.overdueMinor > 0 ? 'text-destructive' : ''}`}>
                      {c.overdueMinor !== 0 ? formatMoney(c.overdueMinor, c.currency) : '—'}
                    </TableCell>
                    <TableCell>{c.oldestDueDate ? formatDate(c.oldestDueDate) : '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {docs && docs.length > 0 ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">{customer ? t('payments.documents_of', { name: customer.name }) : t('payments.documents')}</CardTitle>
            {customer ? (
              <Button variant="ghost" size="sm" onClick={() => setCustomer(null)}>
                {t('payments.show_all')}
              </Button>
            ) : null}
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-36">{t('payments.col_document')}</TableHead>
                  <TableHead>{t('payments.customer')}</TableHead>
                  <TableHead className="w-28">{t('payments.col_due')}</TableHead>
                  <TableHead className="w-32 text-right">{t('sales.gross')}</TableHead>
                  <TableHead className="w-32 text-right">{t('payments.col_open')}</TableHead>
                  <TableHead className="w-32">{t('sales.status')}</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {docs.map((d) => {
                  const state = paymentState(d);
                  const days = daysOverdue(d.dueDate);
                  return (
                    <TableRow key={d['@id']}>
                      <TableCell className="font-mono text-xs">
                        <Link to={`/sales-documents/${d.id}`} className="hover:underline">
                          {d.number}
                        </Link>
                      </TableCell>
                      <TableCell>{d.customerName}</TableCell>
                      <TableCell className="text-xs">
                        {d.dueDate ? formatDate(d.dueDate) : '—'}
                        {days > 0 ? <span className="block text-destructive">{t('payments.days_overdue', { count: days })}</span> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(d.grossMinor, d.currency)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(d.openMinor ?? 0, d.currency)}</TableCell>
                      <TableCell>{state ? <Badge variant={PAYMENT_STATE_BADGE[state]}>{t(`payments.state_${state}`)}</Badge> : null}</TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setPaying(d)}
                          aria-label={t('payments.record_for', { number: d.number })}
                          title={t('payments.record_for', { number: d.number })}
                        >
                          <Plus className="size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      <RecordPaymentDialog open={paying !== undefined} onOpenChange={(o) => !o && setPaying(undefined)} onDone={load} document={paying ?? null} />
    </div>
  );
}
