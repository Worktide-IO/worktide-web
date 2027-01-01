import { useTranslation } from 'react-i18next';
import { Loader2, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { CustomerCombobox } from '@/components/CustomerCombobox';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { apiErrorText } from '@/lib/erpSettings';
import { formatDate, intlLocale } from '@/lib/intl';
import { formatMoney } from '@/lib/money';
import {
  allocatePayment,
  bookBankTransaction,
  fetchOpenDocuments,
  isoToday,
  minorToInput,
  parseSignedMinor,
  PAYMENT_METHODS,
  recordPayment,
  type BankSuggestion,
  type BankTransaction,
  type Payment,
  type PaymentKind,
  type PaymentMethod,
} from '@/lib/payments';
import type { SalesDocumentJsonld } from '@/lib/sales';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
  /** Start from this document: its customer, currency and open amount. */
  document?: SalesDocumentJsonld | null;
  /** Allocate what is left of an existing payment instead of recording a new one. */
  payment?: Payment | null;
  /** Book a bank transaction (E4b): amount, date and text come from the bank; the suggestion pre-fills the rest. */
  transaction?: BankTransaction | null;
  suggestion?: BankSuggestion | null;
};

/**
 * Zahlung erfassen (E4a). Money in settles invoices, money back settles
 * credit notes, an offset moves a credit note onto invoices without money.
 * Amounts are entered as positive numbers; the sign follows the document.
 * What is not allocated stays on the payment and can be allocated later.
 */
export function RecordPaymentDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {/* Mounted per opening, so every opening starts from the document or payment given. */}
      {props.open ? <PaymentForm {...props} /> : null}
    </Dialog>
  );
}

function PaymentForm({ onOpenChange, onDone, document, payment, transaction, suggestion }: Props) {
  const { t } = useTranslation();
  const locale = intlLocale();
  const allocateOnly = Boolean(payment);
  const fromBank = Boolean(transaction);
  const credit = (document?.openMinor ?? 0) < 0 || (transaction?.amountMinor ?? 0) < 0;

  const [kind, setKind] = useState<PaymentKind>(
    payment ? (payment.method === 'offset' ? 'offset' : payment.amountMinor < 0 ? 'refund' : 'incoming') : credit ? 'refund' : 'incoming',
  );
  const [customer, setCustomer] = useState<string | null>(
    payment?.customer ?? document?.customer ?? (suggestion?.customer ? `/v1/customers/${suggestion.customer.id}` : null),
  );
  const [method, setMethod] = useState<Exclude<PaymentMethod, 'offset'>>('bank_transfer');
  const [receivedOn, setReceivedOn] = useState(transaction?.bookingDate ?? isoToday());
  const [amount, setAmount] = useState(
    transaction
      ? minorToInput(Math.abs(transaction.amountMinor), locale)
      : payment
      ? minorToInput(Math.abs(payment.unallocatedMinor), locale)
      : document?.openMinor
        ? minorToInput(Math.abs(document.openMinor), locale)
        : '',
  );
  const [currency, setCurrency] = useState(transaction?.currency ?? payment?.currency ?? document?.currency ?? 'EUR');
  const [reference, setReference] = useState(payment ? '' : (document?.number ?? ''));
  const [note, setNote] = useState('');
  const [loaded, setLoaded] = useState<{ customer: string; docs: SalesDocumentJsonld[] } | null>(null);
  const [alloc, setAlloc] = useState<Record<string, string>>(() => {
    if (suggestion) {
      return Object.fromEntries(suggestion.allocations.map((a) => [a.document, minorToInput(Math.abs(a.amountMinor), locale)]));
    }
    return document?.['@id'] && document.openMinor ? { [document['@id']]: minorToInput(Math.abs(document.openMinor), locale) } : {};
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!customer) return;
    let cancelled = false;
    fetchOpenDocuments(customer)
      .then((d) => !cancelled && setLoaded({ customer, docs: d }))
      .catch(() => !cancelled && setLoaded({ customer, docs: [] }));
    return () => {
      cancelled = true;
    };
  }, [customer]);

  const docsLoading = Boolean(customer) && loaded?.customer !== customer;
  const docs = useMemo(() => (customer && loaded?.customer === customer ? loaded.docs : []), [customer, loaded]);

  const candidates = useMemo(
    () =>
      docs.filter(
        (d) =>
          d.currency === currency &&
          (kind === 'offset' || (kind === 'incoming' ? (d.openMinor ?? 0) > 0 : (d.openMinor ?? 0) < 0)),
      ),
    [docs, currency, kind],
  );
  const currencies = useMemo(() => [...new Set([currency, ...docs.map((d) => d.currency)])], [docs, currency]);

  const amountMinor = kind === 'offset' ? 0 : parseSignedMinor(amount);
  const signedAmount = amountMinor == null ? null : kind === 'refund' ? -Math.abs(amountMinor) : Math.abs(amountMinor);

  // Allocations as the API wants them: the sign of what is open on each document.
  const rows = candidates
    .filter((d) => alloc[d['@id']] !== undefined)
    .map((d) => {
      const magnitude = parseSignedMinor(alloc[d['@id']] ?? '');
      const sign = (d.openMinor ?? 0) < 0 ? -1 : 1;
      return { doc: d, magnitude, signed: magnitude == null ? null : sign * Math.abs(magnitude) };
    });
  const allocated = rows.reduce((s, r) => s + (r.signed ?? 0), 0);
  const invoiceSide = rows.filter((r) => (r.doc.openMinor ?? 0) > 0).reduce((s, r) => s + (r.signed ?? 0), 0);
  const creditSide = -rows.filter((r) => (r.doc.openMinor ?? 0) < 0).reduce((s, r) => s + (r.signed ?? 0), 0);

  const blocked = (() => {
    // From the bank, money without a known payer may be parked unallocated.
    if (!customer && !(fromBank && rows.length === 0)) return t('payments.pick_customer');
    if (kind !== 'offset' && (signedAmount == null || signedAmount === 0)) return t('payments.amount_missing');
    if (!receivedOn || receivedOn > isoToday()) return t('payments.date_future');
    for (const r of rows) {
      if (r.magnitude == null || r.magnitude <= 0) return t('payments.alloc_invalid', { number: r.doc.number });
      if (Math.abs(r.signed ?? 0) > Math.abs(r.doc.openMinor ?? 0)) {
        return t('payments.alloc_too_much', { number: r.doc.number, open: formatMoney(Math.abs(r.doc.openMinor ?? 0), currency) });
      }
    }
    if (kind === 'offset') {
      if (invoiceSide === 0 || creditSide === 0) return t('payments.offset_both');
      if (invoiceSide !== creditSide) return t('payments.offset_unbalanced');
    } else if (signedAmount != null && Math.abs(allocated) > Math.abs(signedAmount)) {
      return t('payments.alloc_over');
    }
    if (allocateOnly && rows.length === 0) return t('payments.pick_document');
    return null;
  })();

  const rest = kind === 'offset' || signedAmount == null ? 0 : Math.abs(signedAmount) - Math.abs(allocated);

  /** Oldest due first, as much as the amount covers. */
  const distribute = () => {
    if (kind === 'offset' || signedAmount == null) return;
    let left = Math.abs(signedAmount);
    const next: Record<string, string> = {};
    for (const d of candidates) {
      if (left <= 0) break;
      const take = Math.min(left, Math.abs(d.openMinor ?? 0));
      next[d['@id']] = minorToInput(take, locale);
      left -= take;
    }
    setAlloc(next);
  };

  const toggle = (d: SalesDocumentJsonld, on: boolean) => {
    setAlloc((prev) => {
      const next = { ...prev };
      if (on) next[d['@id']] = minorToInput(Math.abs(d.openMinor ?? 0), locale);
      else delete next[d['@id']];
      return next;
    });
  };

  const submit = async () => {
    setSaving(true);
    const allocations = rows.map((r) => ({ document: r.doc['@id'], amountMinor: r.signed ?? 0 }));
    try {
      if (transaction) {
        await bookBankTransaction(transaction.id, { customer, allocations, note: note || null });
      } else if (payment) {
        await allocatePayment(payment.id, allocations);
      } else {
        await recordPayment({
          customer,
          amountMinor: signedAmount ?? 0,
          currency,
          receivedOn,
          method: kind === 'offset' ? 'offset' : method,
          reference: reference || null,
          note: note || null,
          allocations,
        });
      }
      toast.success(t(transaction ? 'bank.booked' : payment ? 'payments.allocated' : 'payments.recorded'));
      onOpenChange(false);
      onDone();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('payments.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t(transaction ? 'bank.book_title' : payment ? 'payments.allocate_title' : 'payments.record_title')}</DialogTitle>
          <DialogDescription>{t(`payments.kind_hint_${kind}`)}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          {transaction ? (
            <dl className="grid gap-x-4 gap-y-1 rounded-md border bg-muted/40 p-3 text-sm sm:col-span-2 sm:grid-cols-[auto_1fr]">
              <dt className="text-muted-foreground">{t('bank.col_amount')}</dt>
              <dd className="font-medium tabular-nums">{formatMoney(transaction.amountMinor, transaction.currency)}</dd>
              <dt className="text-muted-foreground">{t('bank.col_date')}</dt>
              <dd>{formatDate(transaction.bookingDate)}</dd>
              <dt className="text-muted-foreground">{t('bank.col_payer')}</dt>
              <dd>
                {transaction.counterpartyName ?? '—'}
                {transaction.counterpartyIban ? <span className="ml-2 font-mono text-xs text-muted-foreground">{transaction.counterpartyIban}</span> : null}
              </dd>
              <dt className="text-muted-foreground">{t('bank.col_text')}</dt>
              <dd className="break-words">{transaction.remittance ?? transaction.reference ?? '—'}</dd>
            </dl>
          ) : null}

          {!allocateOnly && !fromBank ? (
            <div className="space-y-1 sm:col-span-2">
              <Label>{t('payments.kind')}</Label>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('payments.kind')}>
                {(['incoming', 'refund', 'offset'] as const).map((k) => (
                  <Button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={kind === k}
                    variant={kind === k ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => {
                      setKind(k);
                      setAlloc({});
                    }}
                  >
                    {t(`payments.kind_${k}`)}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="space-y-1 sm:col-span-2">
            <Label>{t('payments.customer')}</Label>
            <CustomerCombobox
              value={customer}
              onChange={(c) => {
                setCustomer(c);
                setAlloc({});
              }}
              disabled={allocateOnly}
            />
          </div>

          {!allocateOnly && !fromBank && kind !== 'offset' ? (
            <>
              <div className="space-y-1">
                <Label htmlFor="pay-amount">{t(kind === 'refund' ? 'payments.amount_refund' : 'payments.amount')}</Label>
                <div className="flex gap-2">
                  <Input id="pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
                  <Select value={currency} onValueChange={(c) => { setCurrency(c); setAlloc({}); }}>
                    <SelectTrigger className="w-24" aria-label={t('payments.currency')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[...new Set([...currencies, 'EUR', 'CHF'])].map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1">
                <Label>{t('payments.method')}</Label>
                <Select value={method} onValueChange={(m) => setMethod(m as typeof method)}>
                  <SelectTrigger aria-label={t('payments.method')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {t(`payments.method_${m}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : null}

          {!allocateOnly && !fromBank ? (
            <>
              <div className="space-y-1">
                <Label htmlFor="pay-date">{t(kind === 'offset' ? 'payments.offset_date' : 'payments.received_on')}</Label>
                <Input id="pay-date" type="date" max={isoToday()} value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pay-ref">{t('payments.reference')}</Label>
                <Input id="pay-ref" value={reference} maxLength={500} onChange={(e) => setReference(e.target.value)} />
              </div>
            </>
          ) : null}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label>{t(kind === 'offset' ? 'payments.offset_documents' : 'payments.settles')}</Label>
            {kind !== 'offset' && candidates.length > 0 ? (
              <Button type="button" variant="ghost" size="sm" onClick={distribute} disabled={signedAmount == null || signedAmount === 0}>
                <Wand2 className="size-4" />
                {t('payments.distribute')}
              </Button>
            ) : null}
          </div>
          {!customer ? (
            <p className="text-sm text-muted-foreground">{t(fromBank ? 'bank.no_customer_hint' : 'payments.pick_customer_first')}</p>
          ) : docsLoading ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : candidates.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t(`payments.nothing_open_${kind}`)}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>{t('payments.col_document')}</TableHead>
                  <TableHead className="w-28">{t('payments.col_due')}</TableHead>
                  <TableHead className="w-32 text-right">{t('payments.col_open')}</TableHead>
                  <TableHead className="w-36 text-right">{t('payments.col_settle')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {candidates.map((d) => {
                  const on = alloc[d['@id']] !== undefined;
                  const label = `${t(`erp_settings.doc.${d.type}`)} ${d.number ?? ''}`;
                  return (
                    <TableRow key={d['@id']}>
                      <TableCell>
                        <Checkbox checked={on} onCheckedChange={(v) => toggle(d, v === true)} aria-label={t('payments.settle_document', { document: label })} />
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-xs">{d.number}</span>{' '}
                        <span className="text-xs text-muted-foreground">{t(`erp_settings.doc.${d.type}`)}</span>
                      </TableCell>
                      <TableCell className="text-xs">{d.dueDate ? formatDate(d.dueDate) : '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(Math.abs(d.openMinor ?? 0), d.currency)}</TableCell>
                      <TableCell className="text-right">
                        <Input
                          inputMode="decimal"
                          className="h-8 text-right"
                          disabled={!on}
                          value={alloc[d['@id']] ?? ''}
                          onChange={(e) => setAlloc((p) => ({ ...p, [d['@id']]: e.target.value }))}
                          aria-label={t('payments.settle_amount', { document: label })}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {kind !== 'offset' && signedAmount && (customer || !fromBank) ? (
            <p className="text-sm text-muted-foreground">
              {rest > 0
                ? t('payments.rest_stays', { amount: formatMoney(rest, currency) })
                : t('payments.fully_allocated')}
            </p>
          ) : null}
          {kind === 'offset' && (invoiceSide > 0 || creditSide > 0) ? (
            <p className="text-sm text-muted-foreground">
              {t('payments.offset_sums', { invoices: formatMoney(invoiceSide, currency), credits: formatMoney(creditSide, currency) })}
            </p>
          ) : null}
        </div>

        {!allocateOnly ? (
          <div className="space-y-1">
            <Label htmlFor="pay-note">{t('payments.note')}</Label>
            <Textarea id="pay-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        ) : null}

        <DialogFooter className="items-center gap-2">
          {blocked ? <span className="mr-auto text-xs text-muted-foreground">{blocked}</span> : null}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('action.cancel')}
          </Button>
          <Button onClick={submit} disabled={Boolean(blocked) || saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t(transaction ? 'bank.book' : payment ? 'payments.allocate' : 'payments.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
  );
}
