import { useTranslation } from 'react-i18next';
import { Banknote, Link2, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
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
import { apiErrorText, useWorkspaceList } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { formatMoney } from '@/lib/money';
import { deletePayment, type Payment } from '@/lib/payments';
import { useCapability } from '@/lib/sales';

import { RecordPaymentDialog } from './RecordPaymentDialog';

/**
 * Zahlungen (module payments): every payment with what it settles. A
 * payment with money left over is allocated later; a wrong one is deleted,
 * which reopens the documents it settled.
 */
export function PaymentsPage() {
  const { t } = useTranslation();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const on = isEnabled('payments');
  const { allowed, isLoading: rightsLoading } = useCapability('payment.manage');
  const list = useWorkspaceList<Payment & { '@type': string }>('payments', on && allowed);
  const rows = list.rows as unknown as Payment[];
  const [recording, setRecording] = useState(false);
  const [allocating, setAllocating] = useState<Payment | null>(null);
  const [deleting, setDeleting] = useState<Payment | null>(null);

  useEffect(() => {
    document.title = `${t('payments.title')} · Worktide`;
  }, [t]);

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

  const remove = async () => {
    if (!deleting) return;
    try {
      await deletePayment(deleting.id);
      toast.success(t('payments.deleted'));
      list.refresh();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('payments.delete_failed'));
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl">
            <Banknote className="size-6 text-muted-foreground" />
            {t('payments.title')}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('payments.intro')}</p>
        </div>
        <Button onClick={() => setRecording(true)}>
          <Plus className="size-4" />
          {t('payments.record')}
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          {list.isLoading || rightsLoading || modulesLoading ? (
            <Skeleton className="m-4 h-40" />
          ) : rows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t('payments.empty')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-28">{t('payments.received_on')}</TableHead>
                  <TableHead>{t('payments.customer')}</TableHead>
                  <TableHead className="w-36">{t('payments.method')}</TableHead>
                  <TableHead>{t('payments.settles')}</TableHead>
                  <TableHead className="w-32 text-right">{t('payments.amount')}</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{formatDate(p.receivedOn)}</TableCell>
                    <TableCell>
                      {p.customerName ?? '—'}
                      {p.reference ? <span className="block text-xs text-muted-foreground">{p.reference}</span> : null}
                    </TableCell>
                    <TableCell>
                      {t(`payments.method_${p.method}`)}
                      {p.amountMinor < 0 ? <span className="block text-xs text-muted-foreground">{t('payments.kind_refund')}</span> : null}
                    </TableCell>
                    <TableCell className="text-xs">
                      <ul className="space-y-0.5">
                        {p.allocationList.map((a) => (
                          <li key={a.id}>
                            <Link to={`/sales-documents/${a.document.split('/').pop()}`} className="font-mono hover:underline">
                              {a.documentNumber}
                            </Link>{' '}
                            <span className="tabular-nums text-muted-foreground">{formatMoney(a.amountMinor, p.currency)}</span>
                          </li>
                        ))}
                      </ul>
                      {p.unallocatedMinor !== 0 ? (
                        <Badge variant="outline" className="mt-1">
                          {t('payments.unallocated_badge', { amount: formatMoney(p.unallocatedMinor, p.currency) })}
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{p.method === 'offset' ? '—' : formatMoney(p.amountMinor, p.currency)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {p.unallocatedMinor !== 0 ? (
                          <Button variant="ghost" size="icon" onClick={() => setAllocating(p)} aria-label={t('payments.allocate')} title={t('payments.allocate')}>
                            <Link2 className="size-4" />
                          </Button>
                        ) : null}
                        <Button variant="ghost" size="icon" onClick={() => setDeleting(p)} aria-label={t('payments.delete')} title={t('payments.delete')}>
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <RecordPaymentDialog open={recording} onOpenChange={setRecording} onDone={list.refresh} />
      <RecordPaymentDialog open={allocating !== null} onOpenChange={(o) => !o && setAllocating(null)} onDone={list.refresh} payment={allocating} />

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('payments.delete_title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && deleting.allocationList.length > 0
                ? t('payments.delete_text', { count: deleting.allocationList.length })
                : t('payments.delete_text_unallocated')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={remove}>{t('payments.delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
