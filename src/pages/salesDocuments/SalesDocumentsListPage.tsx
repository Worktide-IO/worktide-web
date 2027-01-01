import { useTable, type CrudFilter } from '@refinedev/core';
import { useTranslation } from 'react-i18next';
import { FileText, Loader2, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';

import { CustomerCombobox } from '@/components/CustomerCombobox';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import { apiErrorText } from '@/lib/erpSettings';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { formatMoney } from '@/lib/money';
import { PAYMENT_STATE_BADGE, paymentState } from '@/lib/payments';
import type { Row } from '@/lib/refine';
import {
  CREATABLE_TYPES,
  SALES_TYPES,
  STATUS_BADGE,
  useCapability,
  type SalesDocumentJsonld,
  type SalesDocumentStatus,
  type SalesDocumentType,
} from '@/lib/sales';

type D = Row<SalesDocumentJsonld>;

/**
 * Sales documents of the workspace: one list for every type, narrowed by a
 * type tab, a status and the number. Drafts show "Entwurf" where posted
 * documents show their number.
 */
export function SalesDocumentsListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const paymentsOn = isEnabled('payments');
  const { allowed: canCreate, isLoading: rightsLoading } = useCapability('sales_document.create');
  const [type, setType] = useState<SalesDocumentType | 'all'>('all');
  const [status, setStatus] = useState<SalesDocumentStatus | 'all'>('all');
  const [number, setNumber] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    document.title = `${t('sales.title')} · Worktide`;
  }, [t]);

  const { tableQuery, setFilters, setCurrentPage, currentPage, pageCount } = useTable<D>({
    resource: 'business_documents',
    sorters: { initial: [{ field: 'documentDate', order: 'desc' }, { field: 'createdAt', order: 'desc' }] },
    pagination: { currentPage: 1, pageSize: 50 },
    syncWithLocation: false,
    queryOptions: { enabled: isEnabled('sales') },
  });

  useEffect(() => {
    const wsId = readAuth(WORKSPACE_STORAGE_KEY);
    const filters: CrudFilter[] = [{ field: 'workspace', operator: 'eq', value: `/v1/workspaces/${wsId}` }];
    if (type !== 'all') filters.push({ field: 'type', operator: 'eq', value: type });
    if (status !== 'all') filters.push({ field: 'status', operator: 'eq', value: status });
    if (number.trim()) filters.push({ field: 'number', operator: 'contains', value: number.trim() });
    setFilters(filters, 'replace');
    setCurrentPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, status, number]);

  const rows = tableQuery.data?.data ?? [];

  if (!modulesLoading && !isEnabled('sales')) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {t('sales.no_module')}{' '}
          <Link to="/modules" className="text-primary underline underline-offset-2">
            {t('erp_settings.to_modules')}
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h2 className="flex items-center gap-2 text-2xl">
          <FileText className="size-6 text-muted-foreground" />
          {t('sales.title')}
        </h2>
        <Button
          onClick={() => setCreating(true)}
          disabled={!canCreate}
          title={canCreate || rightsLoading ? undefined : t('sales.no_create_right')}
        >
          <Plus className="size-4" />
          {t('sales.new')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={type} onValueChange={(v) => setType(v as SalesDocumentType | 'all')}>
          <TabsList className="flex-wrap">
            <TabsTrigger value="all">{t('sales.all_types')}</TabsTrigger>
            {SALES_TYPES.map((ty) => (
              <TabsTrigger key={ty} value={ty}>
                {t(`erp_settings.doc.${ty}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Select value={status} onValueChange={(v) => setStatus(v as SalesDocumentStatus | 'all')}>
          <SelectTrigger className="w-40" aria-label={t('sales.status')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('sales.all_status')}</SelectItem>
            {(['draft', 'posted', 'cancelled'] as const).map((s) => (
              <SelectItem key={s} value={s}>
                {t(`sales.status_${s}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative">
          <Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="w-48 pl-8"
            placeholder={t('sales.search_number')}
            aria-label={t('sales.search_number')}
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {tableQuery.isLoading ? (
            <Skeleton className="m-4 h-40" />
          ) : rows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t('sales.empty')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-40">{t('sales.number')}</TableHead>
                  <TableHead className="w-40">{t('sales.type')}</TableHead>
                  <TableHead>{t('sales.customer')}</TableHead>
                  <TableHead className="w-28">{t('sales.date')}</TableHead>
                  <TableHead className="w-32 text-right">{t('sales.gross')}</TableHead>
                  <TableHead className="w-44">{t('sales.status')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((d) => (
                  <TableRow key={d.id} className="cursor-pointer" onClick={() => navigate(`/sales-documents/${d.id}`)}>
                    <TableCell className="font-mono text-xs">
                      <Link to={`/sales-documents/${d.id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                        {d.number ?? t('sales.status_draft')}
                      </Link>
                    </TableCell>
                    <TableCell>{t(`erp_settings.doc.${d.type}`)}</TableCell>
                    <TableCell>{d.customerName}</TableCell>
                    <TableCell>{formatDate(d.documentDate)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(d.grossMinor, d.currency)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={STATUS_BADGE[d.status]}>{t(`sales.status_${d.status}`)}</Badge>
                        {paymentsOn && d.status === 'posted' && paymentState(d) ? (
                          <Badge variant={PAYMENT_STATE_BADGE[paymentState(d)!]}>{t(`payments.state_${paymentState(d)}`)}</Badge>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {pageCount > 1 ? (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => setCurrentPage(currentPage - 1)}>
            {t('sales.page_prev')}
          </Button>
          <span>
            {currentPage} / {pageCount}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={currentPage >= pageCount}
            onClick={() => setCurrentPage(currentPage + 1)}
          >
            {t('sales.page_next')}
          </Button>
        </div>
      ) : null}

      {creating ? (
        <NewDocumentDialog
          initialType={type !== 'all' && CREATABLE_TYPES.includes(type) ? type : 'quote'}
          onClose={() => setCreating(false)}
          onCreated={(id) => navigate(`/sales-documents/${id}`)}
        />
      ) : null}
    </div>
  );
}

function NewDocumentDialog({
  initialType,
  onClose,
  onCreated,
}: {
  initialType: SalesDocumentType;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [type, setType] = useState<SalesDocumentType>(initialType);
  const [customer, setCustomer] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const create = async () => {
    if (!customer) return;
    setSaving(true);
    try {
      const wsId = readAuth(WORKSPACE_STORAGE_KEY);
      const r = await api.post<SalesDocumentJsonld>('/business_documents', {
        workspace: `/v1/workspaces/${wsId}`,
        type,
        customer,
      });
      onCreated(r.data.id ?? r.data['@id']?.split('/').pop() ?? '');
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('sales.create_failed'));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('sales.new')}</DialogTitle>
          <DialogDescription>{t('sales.new_hint')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label>{t('sales.type')}</Label>
            <Select value={type} onValueChange={(v) => setType(v as SalesDocumentType)}>
              <SelectTrigger aria-label={t('sales.type')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CREATABLE_TYPES.map((ty) => (
                  <SelectItem key={ty} value={ty}>
                    {t(`erp_settings.doc.${ty}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t('sales.customer')}</Label>
            <CustomerCombobox value={customer} onChange={setCustomer} className="w-full" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button onClick={() => void create()} disabled={!customer || saving} title={customer ? undefined : t('sales.pick_customer')}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('sales.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
