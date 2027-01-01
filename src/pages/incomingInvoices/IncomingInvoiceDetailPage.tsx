import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowLeft, Check, Download, Loader2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';

import { CustomerCombobox } from '@/components/CustomerCombobox';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { apiErrorText } from '@/lib/erpSettings';
import {
  approveIncomingInvoice,
  blobErrorText,
  downloadOriginal,
  INCOMING_STATUS_BADGE,
  rejectIncomingInvoice,
  typeKey,
  unitKey,
  type IncomingInvoice,
} from '@/lib/incomingInvoices';
import { formatDate, intlLocale } from '@/lib/intl';
import { formatMoney } from '@/lib/money';
import { useCapability } from '@/lib/sales';

const KNOWN_WARNINGS = ['totals_mismatch', 'lines_mismatch', 'buyer_mismatch'];

/**
 * One incoming invoice as the supplier sent it. The extracted data is read
 * only; staff assign the supplier, keep a note and approve or reject.
 */
export function IncomingInvoiceDetailPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const { allowed: canCapture } = useCapability('incoming_invoice.capture');
  const { allowed: canApprove, isLoading: rightsLoading } = useCapability('incoming_invoice.approve');
  const [inv, setInv] = useState<IncomingInvoice | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);

  const load = useCallback(
    () =>
      api.get<IncomingInvoice>(`/incoming_invoices/${id}`).then(
        (r) => {
          setInv(r.data);
          setNote(r.data.note ?? '');
        },
        () => setNotFound(true),
      ),
    [id],
  );

  useEffect(() => {
    let cancelled = false;
    api.get<IncomingInvoice>(`/incoming_invoices/${id}`).then(
      (r) => {
        if (cancelled) return;
        setInv(r.data);
        setNote(r.data.note ?? '');
      },
      () => !cancelled && setNotFound(true),
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (inv) document.title = `${inv.documentNumber} · ${t('incoming.title')} · Worktide`;
  }, [inv, t]);

  const run = async (key: string, fn: () => Promise<unknown>, success?: string) => {
    setBusy(key);
    try {
      await fn();
      if (success) toast.success(success);
      await load();
    } catch (err) {
      toast.error((await blobErrorText(err)) ?? apiErrorText(err) ?? t('incoming.action_failed'));
    } finally {
      setBusy(null);
    }
  };

  const patch = (body: Partial<Pick<IncomingInvoice, 'supplier' | 'note'>>, success: string) =>
    run('save', () => api.patch(`/incoming_invoices/${id}`, body, { headers: { 'Content-Type': 'application/merge-patch+json' } }), success);

  if (notFound) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {t('incoming.not_found')}{' '}
          <Link to="/incoming-invoices" className="text-primary underline underline-offset-2">
            {t('incoming.back')}
          </Link>
        </CardContent>
      </Card>
    );
  }
  if (!inv) return <Skeleton className="h-64" />;

  const decided = inv.status !== 'received';
  const decideReason = rightsLoading ? '' : !canApprove ? t('incoming.no_approve_right') : decided ? t('incoming.already_decided') : undefined;
  const money = (minor: number) => formatMoney(minor, inv.currency);

  return (
    <div className="space-y-4">
      <Link to="/incoming-invoices" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="size-4" />
        {t('incoming.title')}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex flex-wrap items-center gap-2 text-2xl">
            {t(`incoming.type_${typeKey(inv.typeCode)}`)} {inv.documentNumber}
            <Badge variant={INCOMING_STATUS_BADGE[inv.status]}>{t(`incoming.status_${inv.status}`)}</Badge>
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {inv.sellerName} · {formatDate(inv.issueDate)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy !== null} onClick={() => void run('download', () => downloadOriginal(inv))}>
            {busy === 'download' ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            {t('incoming.original')}
          </Button>
          <Button variant="outline" disabled={decideReason !== undefined || busy !== null} title={decideReason || undefined} onClick={() => setRejecting(true)}>
            <X className="size-4" />
            {t('incoming.reject')}
          </Button>
          <Button
            disabled={decideReason !== undefined || busy !== null}
            title={decideReason || undefined}
            onClick={() => void run('approve', () => approveIncomingInvoice(id), t('incoming.approved_toast'))}
          >
            {busy === 'approve' ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
            {t('incoming.approve')}
          </Button>
        </div>
      </div>

      {inv.warnings.length > 0 ? (
        <div className="space-y-1 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {inv.warnings.map((w) => (
            <p key={w} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {KNOWN_WARNINGS.includes(w) ? t(`incoming.warning_${w}`) : w}
            </p>
          ))}
        </div>
      ) : null}

      {decided ? (
        <p className="text-sm text-muted-foreground">
          {t(inv.status === 'approved' ? 'incoming.decided_approved' : 'incoming.decided_rejected', {
            name: inv.decidedByName ?? '—',
            at: inv.decidedAt ? new Date(inv.decidedAt).toLocaleString(intlLocale()) : '—',
          })}
          {inv.rejectionReason ? ` „${inv.rejectionReason}“` : null}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t('incoming.amounts')}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">{t('incoming.net')}</dt>
              <dd className="text-right tabular-nums">{money(inv.netMinor)}</dd>
              <dt className="text-muted-foreground">{t('incoming.tax')}</dt>
              <dd className="text-right tabular-nums">{money(inv.taxMinor)}</dd>
              <dt className="font-medium">{t('incoming.gross')}</dt>
              <dd className="text-right font-medium tabular-nums">{money(inv.grossMinor)}</dd>
              {inv.duePayableMinor !== inv.grossMinor ? (
                <>
                  <dt className="text-muted-foreground">{t('incoming.due_payable')}</dt>
                  <dd className="text-right tabular-nums">{money(inv.duePayableMinor)}</dd>
                </>
              ) : null}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t('incoming.payment')}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-1 text-sm">
              <Field label={t('incoming.due')} value={inv.dueDate ? formatDate(inv.dueDate) : null} />
              <Field label={t('incoming.iban')} value={inv.payeeIban} mono />
              <Field label={t('incoming.payment_reference')} value={inv.paymentReference} mono />
              <Field label={t('incoming.payment_terms')} value={inv.paymentTerms} />
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t('incoming.seller')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <dl className="space-y-1 text-sm">
              <Field label={t('incoming.vat_id')} value={inv.sellerVatId} mono />
              <Field label={t('incoming.tax_number')} value={inv.sellerTaxNumber} mono />
              <Field label={t('incoming.buyer_reference')} value={inv.buyerReference} mono />
            </dl>
            <div className="space-y-1">
              <Label>{t('incoming.supplier')}</Label>
              <CustomerCombobox
                value={inv.supplier}
                onChange={(v) => void patch({ supplier: v }, t('incoming.saved'))}
                className="w-full"
                disabled={!canCapture || busy !== null}
              />
              {!inv.supplier ? <p className="text-xs text-muted-foreground">{t('incoming.supplier_hint')}</p> : null}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t('incoming.lines')}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('incoming.line_name')}</TableHead>
                <TableHead className="w-28 text-right">{t('incoming.quantity')}</TableHead>
                <TableHead className="w-32 text-right">{t('incoming.unit_price')}</TableHead>
                <TableHead className="w-20 text-right">{t('incoming.rate')}</TableHead>
                <TableHead className="w-32 text-right">{t('incoming.line_net')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {inv.lines.map((l, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <div>{l.name}</div>
                    {l.description ? <div className="text-xs text-muted-foreground">{l.description}</div> : null}
                    {l.sku ? <div className="font-mono text-xs text-muted-foreground">{l.sku}</div> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {l.quantity.toLocaleString(intlLocale())} {unitKey(l.unit) ? t(`incoming.unit.${unitKey(l.unit)}`) : (l.unit ?? '')}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {l.netPrice.toLocaleString(intlLocale(), { style: 'currency', currency: inv.currency, maximumFractionDigits: 4 })}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{l.taxRatePercent === null ? '—' : `${l.taxRatePercent.toLocaleString(intlLocale())} %`}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(l.lineNetMinor)}</TableCell>
                </TableRow>
              ))}
              {inv.taxBreakdown.map((b) => (
                <TableRow key={`${b.category}-${b.ratePercent}`} className="text-muted-foreground">
                  <TableCell colSpan={4} className="text-right text-xs">
                    {t('incoming.tax_line', { rate: b.ratePercent.toLocaleString(intlLocale()), basis: money(b.basisMinor), category: b.category })}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{money(b.taxMinor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t('incoming.note')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} disabled={!canCapture} aria-label={t('incoming.note')} />
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {t('incoming.source', { profile: inv.profile, syntax: inv.syntax.toUpperCase(), file: inv.originalFilename })}
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={!canCapture || busy !== null || note === (inv.note ?? '')}
              onClick={() => void patch({ note: note.trim() === '' ? null : note }, t('incoming.saved'))}
            >
              {t('action.save')}
            </Button>
          </div>
        </CardContent>
      </Card>

      {rejecting ? (
        <RejectDialog
          onClose={() => setRejecting(false)}
          onReject={(reason) =>
            run('reject', () => rejectIncomingInvoice(id, reason), t('incoming.rejected_toast')).then(() => setRejecting(false))
          }
        />
      ) : null}
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={mono ? 'break-all text-right font-mono text-xs' : 'text-right'}>{value}</dd>
    </div>
  );
}

function RejectDialog({ onClose, onReject }: { onClose: () => void; onReject: (reason: string) => Promise<void> }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const valid = reason.trim() !== '' && reason.length <= 500;

  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('incoming.reject_title')}</DialogTitle>
          <DialogDescription>{t('incoming.reject_hint')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="reject-reason">{t('incoming.reject_reason')}</Label>
          <Textarea id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button
            variant="destructive"
            disabled={!valid || saving}
            title={valid ? undefined : t('incoming.reject_reason_missing')}
            onClick={() => {
              setSaving(true);
              void onReject(reason.trim()).finally(() => setSaving(false));
            }}
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('incoming.reject')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
