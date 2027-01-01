import { useTranslation } from 'react-i18next';
import { Plus, Unlink } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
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
import { api } from '@/lib/api';
import { apiErrorText } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { formatMoney } from '@/lib/money';
import { deleteAllocation, PAYMENT_STATE_BADGE, paymentState, type PaymentAllocation } from '@/lib/payments';
import { useCapability, type SalesDocumentJsonld } from '@/lib/sales';

import { RecordPaymentDialog } from './RecordPaymentDialog';

/**
 * Payment status of a posted invoice or credit note (E4a): what is open,
 * when it was settled, and — for people who manage payments — the payments
 * that settle it, with recording and removing right here.
 */
export function DocumentPaymentsCard({
  doc,
  onChanged,
  onAllocationCount,
}: {
  doc: SalesDocumentJsonld;
  onChanged: () => void;
  onAllocationCount?: (count: number) => void;
}) {
  const { t } = useTranslation();
  const { isEnabled } = useWorkspaceModules();
  const on = isEnabled('payments');
  const { allowed: canManage } = useCapability('payment.manage');
  const [allocations, setAllocations] = useState<PaymentAllocation[]>([]);
  const [paying, setPaying] = useState(false);
  const [removing, setRemoving] = useState<PaymentAllocation | null>(null);

  const load = useCallback(() => {
    if (!on || !canManage || !doc['@id']) return;
    api
      .get<{ member: PaymentAllocation[] }>('/payment_allocations', { params: { document: doc['@id'] } })
      .then((r) => {
        setAllocations(r.data.member ?? []);
        onAllocationCount?.(r.data.member?.length ?? 0);
      })
      .catch(() => setAllocations([]));
  }, [on, canManage, doc, onAllocationCount]);

  useEffect(load, [load]);

  const state = paymentState(doc);
  if (!on || state === null) return null;

  const changed = () => {
    load();
    onChanged();
  };

  const remove = async () => {
    if (!removing) return;
    try {
      await deleteAllocation(removing.id);
      toast.success(t('payments.unallocated'));
      changed();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('payments.delete_failed'));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          {t('payments.card_title')}
          <Badge variant={PAYMENT_STATE_BADGE[state]}>{t(`payments.state_${state}`)}</Badge>
        </CardTitle>
        {canManage && doc.openMinor ? (
          <Button size="sm" variant="outline" onClick={() => setPaying(true)}>
            <Plus className="size-4" />
            {t('payments.record')}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>
          {doc.openMinor === 0
            ? doc.settledOn
              ? t('payments.settled_on', { date: formatDate(doc.settledOn) })
              : t('payments.state_paid')
            : (doc.openMinor ?? 0) < 0
              ? t('payments.credit_open', { amount: formatMoney(-(doc.openMinor ?? 0), doc.currency) })
              : t('payments.still_open', { amount: formatMoney(doc.openMinor ?? 0, doc.currency) })}
        </p>
        {doc.type === 'invoice' && (doc.dunnedLevel ?? 0) > 0 && doc.dunnedOn ? (
          <p className="text-destructive">{t('dunning.invoice_dunned', { level: doc.dunnedLevel, date: formatDate(doc.dunnedOn) })}</p>
        ) : null}
        {allocations.length > 0 ? (
          <ul className="divide-y rounded-md border">
            {allocations.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span>
                  {formatDate(a.receivedOn)} · {t(`payments.method_${a.method}`)}
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{formatMoney(Math.abs(a.amountMinor), doc.currency)}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    onClick={() => setRemoving(a)}
                    aria-label={t('payments.unallocate')}
                    title={t('payments.unallocate')}
                  >
                    <Unlink className="size-4" />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>

      <RecordPaymentDialog open={paying} onOpenChange={setPaying} onDone={changed} document={doc} />
      <AlertDialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('payments.unallocate_title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('payments.unallocate_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={remove}>{t('payments.unallocate')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
