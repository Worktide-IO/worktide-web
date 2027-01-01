import { useTable, type CrudFilter } from '@refinedev/core';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, FileInput, Loader2, Search, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { readAuth, WORKSPACE_STORAGE_KEY } from '@/lib/api';
import { apiErrorText } from '@/lib/erpSettings';
import {
  INCOMING_STATUS_BADGE,
  uploadIncomingInvoice,
  type IncomingInvoice,
  type IncomingInvoiceStatus,
} from '@/lib/incomingInvoices';
import { formatDate } from '@/lib/intl';
import { useWorkspaceModules } from '@/lib/modules';
import { formatMoney } from '@/lib/money';
import { useCapability } from '@/lib/sales';

type Row = IncomingInvoice & { id: string };

/**
 * Incoming e-invoices: what arrived by mail in a shared mailbox or was
 * uploaded, newest invoice date first. "Eingegangen" is the work queue.
 */
export function IncomingInvoicesListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isEnabled, isLoading: modulesLoading } = useWorkspaceModules();
  const { allowed: canCapture, isLoading: rightsLoading } = useCapability('incoming_invoice.capture');
  const [status, setStatus] = useState<IncomingInvoiceStatus | 'all'>('received');
  const [search, setSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = `${t('incoming.title')} · Worktide`;
  }, [t]);

  const { tableQuery, setFilters, setCurrentPage, currentPage, pageCount } = useTable<Row>({
    resource: 'incoming_invoices',
    sorters: { initial: [{ field: 'issueDate', order: 'desc' }, { field: 'createdAt', order: 'desc' }] },
    pagination: { currentPage: 1, pageSize: 50 },
    syncWithLocation: false,
    queryOptions: { enabled: isEnabled('einvoice') },
  });

  useEffect(() => {
    const filters: CrudFilter[] = [{ field: 'workspace', operator: 'eq', value: `/v1/workspaces/${readAuth(WORKSPACE_STORAGE_KEY)}` }];
    if (status !== 'all') filters.push({ field: 'status', operator: 'eq', value: status });
    if (search.trim()) filters.push({ field: 'sellerName', operator: 'contains', value: search.trim() });
    setFilters(filters, 'replace');
    setCurrentPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, search]);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const { invoice, created } = await uploadIncomingInvoice(file);
      if (created) toast.success(t('incoming.imported', { number: invoice.documentNumber, seller: invoice.sellerName }));
      else toast.info(t('incoming.already_imported', { number: invoice.documentNumber }));
      navigate(`/incoming-invoices/${invoice.id}`);
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('incoming.import_failed'));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  if (!modulesLoading && !isEnabled('einvoice')) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {t('incoming.no_module')}{' '}
          <Link to="/modules" className="text-primary underline underline-offset-2">
            {t('erp_settings.to_modules')}
          </Link>
        </CardContent>
      </Card>
    );
  }

  const rows = tableQuery.data?.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-2xl">
            <FileInput className="size-6 text-muted-foreground" />
            {t('incoming.title')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('incoming.intro')}</p>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".xml,.pdf,application/xml,text/xml,application/pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
        <Button
          onClick={() => fileInput.current?.click()}
          disabled={!canCapture || uploading}
          title={canCapture || rightsLoading ? undefined : t('incoming.no_capture_right')}
        >
          {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
          {t('incoming.upload')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={status} onValueChange={(v) => setStatus(v as IncomingInvoiceStatus | 'all')}>
          <TabsList>
            {(['received', 'approved', 'rejected'] as const).map((s) => (
              <TabsTrigger key={s} value={s}>
                {t(`incoming.status_${s}`)}
              </TabsTrigger>
            ))}
            <TabsTrigger value="all">{t('incoming.all')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative">
          <Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="w-56 pl-8"
            placeholder={t('incoming.search_seller')}
            aria-label={t('incoming.search_seller')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {tableQuery.isLoading ? (
            <Skeleton className="m-4 h-40" />
          ) : rows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t(status === 'received' ? 'incoming.empty_received' : 'incoming.empty')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-40">{t('incoming.number')}</TableHead>
                  <TableHead>{t('incoming.supplier')}</TableHead>
                  <TableHead className="w-28">{t('incoming.date')}</TableHead>
                  <TableHead className="w-28">{t('incoming.due')}</TableHead>
                  <TableHead className="w-32 text-right">{t('incoming.gross')}</TableHead>
                  <TableHead className="w-32">{t('incoming.status')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => navigate(`/incoming-invoices/${r.id}`)}>
                    <TableCell className="font-mono text-xs">
                      <Link to={`/incoming-invoices/${r.id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                        {r.documentNumber}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5">
                        {r.supplierName}
                        {r.warnings.length > 0 ? (
                          <AlertTriangle className="size-3.5 text-amber-600" aria-label={t('incoming.has_warnings')} />
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell>{formatDate(r.issueDate)}</TableCell>
                    <TableCell>{r.dueDate ? formatDate(r.dueDate) : '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(r.grossMinor, r.currency)}</TableCell>
                    <TableCell>
                      <Badge variant={INCOMING_STATUS_BADGE[r.status]}>{t(`incoming.status_${r.status}`)}</Badge>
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
          <Button variant="outline" size="sm" disabled={currentPage >= pageCount} onClick={() => setCurrentPage(currentPage + 1)}>
            {t('sales.page_next')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
