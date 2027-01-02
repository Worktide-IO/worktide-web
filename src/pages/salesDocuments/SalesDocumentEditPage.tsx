import { useTranslation } from 'react-i18next';
import { ArrowLeft, Ban, BookCheck, FileCode, FileDown, FileText, Loader2, Mail, Plus, Trash2, Type } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';

import { CustomerCombobox } from '@/components/CustomerCombobox';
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
import { ProductPicker } from '@/components/ProductPicker';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { fetchLinePrices } from '@/lib/articles';
import type { ProductJsonld } from '@/lib/catalog';
import { apiErrorText, usePaymentTerms, useTaxCodes, type TaxCodeJsonld } from '@/lib/erpSettings';
import { formatDate, formatDateTime, intlLocale } from '@/lib/intl';
import { formatMoney } from '@/lib/money';
import { useWorkspaceModules } from '@/lib/modules';
import { fetchWarehouses, type Warehouse } from '@/lib/stock';
import type { Row } from '@/lib/refine';
import { DocumentPaymentsCard } from '@/pages/payments/DocumentPaymentsCard';

import { SendDocumentDialog } from './SendDocumentDialog';
import { fetchSupplierProducts, setPurchaseOrderClosed } from '@/lib/purchasing';
import {
  cancelDocument,
  convertDocument,
  decimalInput,
  documentPath,
  fetchTaxSuggestions,
  idOf,
  isPurchaseType,
  postDocument,
  STATUS_BADGE,
  UNITS,
  useCapability,
  type Address,
  type SalesDocumentJsonld,
  type SalesDocumentType,
  type SalesLineJsonld,
  type TaxSuggestions,
} from '@/lib/sales';

const MERGE_PATCH = { headers: { 'Content-Type': 'application/merge-patch+json' } };

type Doc = SalesDocumentJsonld;
type Line = SalesLineJsonld;

/** "3.0000" → "3", "19.9900" → "19,99" (locale); inputs accept both separators back. */
const showDecimal = (v: string | null | undefined, minFrac = 0): string =>
  v == null || v === ''
    ? ''
    : new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: minFrac, maximumFractionDigits: 4, useGrouping: false }).format(
        Number(v),
      );

const HEADER_FIELDS = ['documentDate', 'servicePeriodStart', 'serviceDate', 'dueDate', 'prepaidAt', 'prepaidVia', 'subject', 'customerReference', 'introText', 'closingText'] as const;
const DATE_FIELDS: readonly string[] = ['documentDate', 'servicePeriodStart', 'serviceDate', 'dueDate', 'prepaidAt'];
const ADDRESS_FIELDS: (keyof Address)[] = ['recipient', 'attention', 'addressLine1', 'addressLine2', 'zip', 'city', 'country'];

/**
 * One sales document. A draft is edited in place — header, address and lines
 * save on their own, totals come back from the API. Posting numbers and
 * freezes it; afterwards the page only reads, converts and cancels.
 */
export function SalesDocumentEditPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [suggestions, setSuggestions] = useState<TaxSuggestions | null>(null);
  const [followUps, setFollowUps] = useState<Doc[]>([]);
  const [related, setRelated] = useState<Record<string, Doc>>({});
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'post' | 'cancel' | 'delete' | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [paymentCount, setPaymentCount] = useState(0);
  const { rows: taxCodes } = useTaxCodes(true);
  const { rows: paymentTerms } = usePaymentTerms(true);
  const { isEnabled } = useWorkspaceModules();
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const inventory = isEnabled('inventory');
  useEffect(() => {
    if (!inventory) return;
    fetchWarehouses().then(setWarehouses).catch(() => setWarehouses([]));
  }, [inventory]);
  // Sales and purchasing documents share the editor; the type decides the rights (E6b).
  const purchase = doc !== null && isPurchaseType(doc.type);
  const salesCreate = useCapability('sales_document.create');
  const salesPost = useCapability('sales_document.post');
  const salesCancel = useCapability('sales_document.cancel');
  const buyCreate = useCapability('purchasing.create');
  const buyApprove = useCapability('purchasing.approve');
  const { allowed: canCreate, isLoading: createLoading } = purchase ? buyCreate : salesCreate;
  const { allowed: canPost, isLoading: postLoading } = purchase ? buyApprove : salesPost;
  const { allowed: canCancel, isLoading: cancelLoading } = purchase ? buyApprove : salesCancel;
  // While the rights load, buttons wait disabled without claiming a missing right.
  const noCreate = createLoading ? undefined : t(purchase ? 'purchase.no_create_right' : 'sales.no_create_right');

  const load = useCallback(() => {
    Promise.all([
      api.get<Doc>(`/business_documents/${id}`),
      api.get<{ member: Line[] }>('/business_document_lines', {
        params: { document: `/v1/business_documents/${id}`, 'order[position]': 'asc', itemsPerPage: 500 },
      }),
      api.get<{ member: Doc[] }>('/business_documents', { params: { source: `/v1/business_documents/${id}` } }),
      // Without a company profile there are no suggestions (422) — the document still opens.
      fetchTaxSuggestions(id).catch(() => null),
    ])
      .then(([d, l, f, s]) => {
        setDoc(d.data);
        setLines(l.data.member ?? []);
        setFollowUps(f.data.member ?? []);
        setSuggestions(s);
        document.title = `${t(`erp_settings.doc.${d.data.type}`)} ${d.data.number ?? ''} · Worktide`;
        const refs = [d.data.source, d.data.corrects].filter((x): x is string => Boolean(x));
        Promise.all(refs.map((iri) => api.get<Doc>(iri.replace(/^\/v1/, '')).then((r) => r.data)))
          .then((docs) => setRelated(Object.fromEntries(docs.map((x) => [x['@id'] ?? '', x]))))
          .catch(() => undefined);
      })
      .catch(() => setNotFound(true));
  }, [id, t]);

  useEffect(() => {
    load();
  }, [load]);

  const activeCodes = useMemo(() => taxCodes.filter((c) => c.active), [taxCodes]);
  const defaultTaxCode = suggestions?.taxCodes[0] ?? activeCodes[0]?.['@id'] ?? null;

  if (notFound) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">{t('sales.not_found')}</CardContent>
      </Card>
    );
  }
  if (!doc) return <Skeleton className="h-96 w-full" />;

  const draft = doc.status === 'draft';
  const editable = draft && canCreate;
  // A reminder without fee has no lines: it demands the invoice's open amount.
  const hasItems = doc?.type === 'dunning_notice' || lines.some((l) => l.lineType === 'item');
  const iri = doc['@id'] ?? `/v1/business_documents/${id}`;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('sales.action_failed'));
    } finally {
      setBusy(null);
    }
  };

  const post = () =>
    run('post', async () => {
      const r = await postDocument(id);
      toast.success(t('sales.posted_as', { number: r.data.number }));
      load();
    });
  const cancel = () =>
    run('cancel', async () => {
      const r = await cancelDocument(id);
      toast.success(r.data.cancellation ? t('sales.cancelled_with', { number: r.data.cancellation.number }) : t('sales.cancelled'));
      load();
    });
  const remove = () =>
    run('delete', async () => {
      await api.delete(`/business_documents/${id}`);
      navigate(purchase ? '/purchase-orders' : '/sales-documents');
    });
  const convert = (type: SalesDocumentType) =>
    run('convert', async () => {
      const r = await convertDocument(id, type);
      navigate(documentPath(type, r.data.id ?? idOf(r.data['@id'])));
    });
  const toggleClosed = () =>
    run('close', async () => {
      await setPurchaseOrderClosed(id, !doc.closedAt);
      toast.success(doc.closedAt ? t('purchase.reopened') : t('purchase.closed_done'));
      load();
    });
  const addLine = (lineType: 'item' | 'text', product?: Row<ProductJsonld>) =>
    run('add', async () => {
      const position = lines.length ? Math.max(...lines.map((l) => l.position)) + 1 : 0;
      // Price list, unit and tax code of the article, as the customer gets it on the document date.
      const priced =
        product && doc
          ? (await fetchLinePrices({ products: [product['@id']], customer: doc.customer, currency: doc.currency, date: doc.documentDate?.slice(0, 10) }))[0]
          : undefined;
      // Bought at the supplier's price (supplier article, E6a), not sold at the list price.
      const bought = product && purchase ? (await fetchSupplierProducts(product['@id'])).find((sp) => sp.supplier === doc.customer) : undefined;
      await api.post('/business_document_lines', {
        document: iri,
        lineType,
        position,
        name: product?.name ?? (lineType === 'text' ? t('sales.new_text') : t('sales.new_item')),
        ...(lineType === 'item'
          ? {
              taxCode: priced?.taxCode ?? defaultTaxCode,
              ...(product
                ? {
                    product: product['@id'],
                    sku: product.sku ?? null,
                    // At least what the supplier sells (E6a).
                    ...(purchase && bought?.minOrderQuantity ? { quantity: bought.minOrderQuantity } : {}),
                    unit: priced?.unit ?? product.unit ?? 'C62',
                    unitPriceNet: purchase
                      ? (bought?.purchasePriceNet ?? '0')
                      : priced?.priceMinor != null
                        ? (priced.priceMinor / 100).toFixed(2)
                        : '0',
                    ...(purchase && bought?.supplierSku ? { description: t('purchase.supplier_sku_line', { sku: bought.supplierSku }) } : {}),
                  }
                : {}),
            }
          : {}),
      });
      load();
    });

  const openPdf = () =>
    run('pdf', async () => {
      // Open the tab synchronously (popup blockers), fill it once the PDF is there.
      const tab = window.open('', '_blank');
      try {
        const r = await api.get<Blob>(`/business_documents/${id}/pdf`, { responseType: 'blob' });
        const url = URL.createObjectURL(r.data);
        if (tab) tab.location.href = url;
        else window.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch (err) {
        tab?.close();
        const blob = (err as { response?: { data?: Blob } })?.response?.data;
        const detail = blob instanceof Blob ? ((JSON.parse(await blob.text()) as { detail?: string }).detail ?? null) : null;
        throw detail ? { response: { data: { detail } } } : err;
      }
    });

  const downloadXRechnung = () =>
    run('xrechnung', async () => {
      const r = await api.get<Blob>(`/business_documents/${id}/xrechnung`, { responseType: 'blob' });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${doc.number}.xml`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });

  const postReason = postLoading ? '' : !canPost ? t(purchase ? 'purchase.no_post_right' : 'sales.no_post_right') : !hasItems ? t('sales.post_needs_items') : undefined;
  const sendReason = postLoading ? '' : !canPost ? t(purchase ? 'purchase.no_post_right' : 'sales.no_send_right') : undefined;
  const cancelReason = cancelLoading
    ? ''
    : !canCancel
    ? t(purchase ? 'purchase.no_post_right' : 'sales.no_cancel_right')
    : doc.type === 'cancellation'
      ? t('sales.cancellation_final')
      : paymentCount > 0
        ? t('payments.cancel_has_payments')
        : undefined;
  const convertInto = suggestions?.convertInto ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link to={purchase ? '/purchase-orders' : '/sales-documents'} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
            <ArrowLeft className="size-4" />
            {t(purchase ? 'purchase.title' : 'sales.title')}
          </Link>
          <h2 className="flex flex-wrap items-center gap-2 text-2xl">
            <FileText className="size-6 text-muted-foreground" />
            {t(`erp_settings.doc.${doc.type}`)} {doc.number ? <span className="font-mono">{doc.number}</span> : null}
            <Badge variant={STATUS_BADGE[doc.status]}>{t(`sales.status_${doc.status}`)}</Badge>
            {doc.closedAt ? <Badge variant="outline">{t('purchase.closed')}</Badge> : null}
          </h2>
          <p className="text-sm text-muted-foreground">
            {doc.customerName}
            {doc.postedAt ? ` · ${t('sales.posted_at', { when: formatDateTime(doc.postedAt) })}` : null}
            {doc.sentAt ? ` · ${t('sales.sent_at', { when: formatDateTime(doc.sentAt) })}` : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            disabled={busy !== null}
            title={draft ? t('sales.pdf_preview_hint') : undefined}
            onClick={() => void openPdf()}
          >
            {busy === 'pdf' ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
            {draft ? t('sales.pdf_preview') : t('sales.pdf')}
          </Button>
          {doc.einvoiceChecksum ? (
            <Button variant="outline" disabled={busy !== null} title={t('sales.xrechnung_hint')} onClick={() => void downloadXRechnung()}>
              {busy === 'xrechnung' ? <Loader2 className="size-4 animate-spin" /> : <FileCode className="size-4" />}
              {t('sales.xrechnung')}
            </Button>
          ) : null}
          {!draft && doc.type !== 'goods_receipt' ? (
            <Button
              variant="outline"
              disabled={sendReason !== undefined || busy !== null}
              title={sendReason || undefined}
              onClick={() => setSendOpen(true)}
            >
              <Mail className="size-4" />
              {t('sales.send')}
            </Button>
          ) : null}
          {draft ? (
            <>
              <Button
                variant="outline"
                disabled={!canCreate || busy !== null}
                title={canCreate ? undefined : noCreate}
                onClick={() => setConfirm('delete')}
              >
                <Trash2 className="size-4" />
                {t('action.delete')}
              </Button>
              <Button disabled={postReason !== undefined || busy !== null} title={postReason || undefined} onClick={() => setConfirm('post')}>
                {busy === 'post' ? <Loader2 className="size-4 animate-spin" /> : <BookCheck className="size-4" />}
                {t(doc.type === 'purchase_order' ? 'purchase.post_order' : doc.type === 'goods_receipt' ? 'purchase.post_receipt' : 'sales.post')}
              </Button>
            </>
          ) : null}
          {doc.status === 'posted' ? (
            <>
              {doc.type === 'purchase_order' ? (
                <Button
                  variant="outline"
                  disabled={!canPost || busy !== null}
                  title={!canPost && !postLoading ? t('purchase.no_post_right') : doc.closedAt ? undefined : t('purchase.close_hint')}
                  onClick={() => void toggleClosed()}
                >
                  {busy === 'close' ? <Loader2 className="size-4 animate-spin" /> : null}
                  {doc.closedAt ? t('purchase.reopen') : t('purchase.close')}
                </Button>
              ) : null}
              {convertInto.length ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      disabled={!canCreate || busy !== null || Boolean(doc.closedAt)}
                      title={doc.closedAt ? t('purchase.closed_no_receipt') : canCreate ? undefined : noCreate}
                    >
                      {busy === 'convert' ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                      {t('sales.convert')}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {convertInto.map((ty) => (
                      <DropdownMenuItem key={ty} onSelect={() => void convert(ty)}>
                        {t(`erp_settings.doc.${ty}`)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
              <Button
                variant="outline"
                disabled={cancelReason !== undefined || busy !== null}
                title={cancelReason || undefined}
                onClick={() => setConfirm('cancel')}
              >
                {busy === 'cancel' ? <Loader2 className="size-4 animate-spin" /> : <Ban className="size-4" />}
                {t('sales.cancel')}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <ChainInfo doc={doc} related={related} followUps={followUps} />

      <div className="grid gap-4 lg:grid-cols-3">
        <HeaderCard
          key={`h-${doc.status}-${doc.customer}`}
          doc={doc}
          editable={editable}
          paymentTerms={paymentTerms.filter((p) => p.active || p['@id'] === doc.paymentTerm)}
          // Only documents that move goods, and only with a choice to make.
          warehouses={inventory && (['delivery_note', 'invoice', 'purchase_order', 'goods_receipt'] as const).some((ty) => ty === doc.type) ? warehouses.filter((w) => w.active || w['@id'] === doc.warehouse) : []}
          onSaved={load}
        />
        <AddressCard key={`a-${doc.status}-${doc.customer}`} doc={doc} editable={editable} onSaved={load} />
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">{t('sales.lines')}</CardTitle>
          {suggestions ? (
            <span className="text-xs text-muted-foreground">{t(`sales.treatment_${suggestions.treatment}`)}</span>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('sales.line_name')}</TableHead>
                <TableHead className="w-24 text-right">{t('sales.quantity')}</TableHead>
                <TableHead className="w-24">{t('sales.unit')}</TableHead>
                <TableHead className="w-28 text-right">{t('sales.unit_price')}</TableHead>
                <TableHead className="w-20 text-right">{t('sales.discount')}</TableHead>
                <TableHead className="w-44">{t('sales.tax_code')}</TableHead>
                <TableHead className="w-28 text-right">{t('sales.line_net')}</TableHead>
                {editable ? <TableHead className="w-10" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={editable ? 8 : 7} className="text-sm text-muted-foreground">
                    {t('sales.no_lines')}
                  </TableCell>
                </TableRow>
              ) : (
                lines.map((l) => (
                  <LineRow
                    key={l.id}
                    line={l}
                    currency={doc.currency}
                    editable={editable}
                    taxCodes={activeCodes}
                    suggested={suggestions?.taxCodes ?? []}
                    onSaved={load}
                  />
                ))
              )}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={6} className="text-right">
                  {t('sales.net')}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(doc.netMinor, doc.currency)}</TableCell>
                {editable ? <TableCell /> : null}
              </TableRow>
              {doc.taxBreakdown.map((b) => (
                <TableRow key={`${b.category}-${b.ratePercent}`}>
                  <TableCell colSpan={6} className="text-right font-normal">
                    {t('sales.tax_row', {
                      category: t(`erp_settings.category.${b.category}`),
                      rate: showDecimal(b.ratePercent),
                      net: formatMoney(b.netMinor, doc.currency),
                    })}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-normal">{formatMoney(b.taxMinor, doc.currency)}</TableCell>
                  {editable ? <TableCell /> : null}
                </TableRow>
              ))}
              <TableRow>
                <TableCell colSpan={6} className="text-right">
                  {t('sales.gross')}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(doc.grossMinor, doc.currency)}</TableCell>
                {editable ? <TableCell /> : null}
              </TableRow>
            </TableFooter>
          </Table>
          {editable ? (
            <div className="flex flex-wrap gap-2 border-t p-3">
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void addLine('item')}>
                <Plus className="size-4" />
                {t('sales.add_item')}
              </Button>
              <ProductPicker disabled={busy !== null} onPick={(p) => void addLine('item', p)} />
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void addLine('text')}>
                <Type className="size-4" />
                {t('sales.add_text')}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {!draft ? <DocumentPaymentsCard doc={doc} onChanged={load} onAllocationCount={setPaymentCount} /> : null}

      {doc.contentHash ? (
        <p className="text-xs text-muted-foreground" title={doc.contentHash}>
          {t('sales.hash', { hash: doc.contentHash.slice(0, 16) })}
        </p>
      ) : null}

      {sendOpen && !draft && doc.number ? (
        <SendDocumentDialog
          documentId={id!}
          fileName={`${doc.number}.pdf`}
          open={sendOpen}
          onOpenChange={setSendOpen}
          onSent={load}
        />
      ) : null}
      <AlertDialog open={confirm !== null} onOpenChange={(o) => (o ? null : setConfirm(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm ? t(`sales.confirm_${confirm}_title`) : null}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'cancel' && (doc.type === 'invoice' || doc.type === 'credit_note')
                ? t('sales.confirm_cancel_invoice')
                : confirm && confirm !== 'delete' && doc.type === 'goods_receipt'
                  ? t(`purchase.confirm_${confirm}_receipt`)
                  : confirm
                  ? t(`sales.confirm_${confirm}_text`)
                  : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('action.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const action = confirm;
                setConfirm(null);
                if (action === 'post') void post();
                if (action === 'cancel') void cancel();
                if (action === 'delete') void remove();
              }}
            >
              {confirm ? t(`sales.confirm_${confirm}_button`) : null}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ChainInfo({ doc, related, followUps }: { doc: Doc; related: Record<string, Doc>; followUps: Doc[] }) {
  const { t } = useTranslation();
  const label = (d: Doc | undefined) =>
    d ? `${t(`erp_settings.doc.${d.type}`)} ${d.number ?? t('sales.status_draft')}` : t('sales.loading');
  const items: { key: string; text: string; to: string }[] = [];
  if (doc.source && doc.source !== doc.corrects) items.push({ key: 'src', text: t('sales.from', { doc: label(related[doc.source]) }), to: documentPath(related[doc.source]?.type ?? doc.type, idOf(doc.source)) });
  if (doc.corrects)
    items.push({ key: 'cor', text: t('sales.corrects', { doc: label(related[doc.corrects]) }), to: documentPath(doc.type, idOf(doc.corrects)) });
  for (const f of followUps)
    items.push({
      key: f['@id'] ?? '',
      text: t(f.type === 'cancellation' ? 'sales.cancelled_by' : 'sales.follow_up', { doc: label(f) }),
      to: documentPath(f.type, idOf(f['@id'])),
    });
  if (!items.length) return null;

  return (
    <div className="flex flex-wrap gap-2 text-sm">
      {items.map((i) => (
        <Link key={i.key} to={i.to} className="rounded-md border px-2 py-1 hover:bg-muted">
          {i.text}
        </Link>
      ))}
    </div>
  );
}

function HeaderCard({
  doc,
  editable,
  paymentTerms,
  warehouses,
  onSaved,
}: {
  doc: Doc;
  editable: boolean;
  paymentTerms: { '@id'?: string; name: string }[];
  warehouses: Warehouse[];
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const initial = useMemo(
    () => ({
      customer: doc.customer,
      paymentTerm: doc.paymentTerm ?? null,
      warehouse: doc.warehouse ?? null,
      ...Object.fromEntries(HEADER_FIELDS.map((k) => [k, (doc[k] as string | null | undefined)?.slice(0, DATE_FIELDS.includes(k) ? 10 : undefined) ?? ''])),
    }),
    [doc],
  ) as Record<string, string | null>;
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const dirty = Object.keys(form).some((k) => (form[k] ?? '') !== (initial[k] ?? ''));

  const save = async () => {
    setSaving(true);
    setErrors({});
    const patch: Record<string, unknown> = {};
    for (const k of Object.keys(form)) {
      if ((form[k] ?? '') !== (initial[k] ?? '')) patch[k] = form[k] === '' ? null : form[k];
    }
    try {
      await api.patch(`/business_documents/${idOf(doc['@id'])}`, patch, MERGE_PATCH);
      onSaved();
    } catch (err) {
      const v = (err as { response?: { data?: { violations?: { propertyPath: string; message: string }[] } } })?.response?.data
        ?.violations;
      if (v?.length) setErrors(Object.fromEntries(v.map((x) => [x.propertyPath, x.message])));
      else toast.error(apiErrorText(err) ?? t('sales.action_failed'));
    } finally {
      setSaving(false);
    }
  };

  const field = (k: string, type: 'date' | 'text' = 'text') => (
    <div className="space-y-1">
      <Label htmlFor={`doc-${k}`}>{t(k === 'customerReference' && isPurchaseType(doc.type) ? 'purchase.field_reference' : `sales.field_${k}`)}</Label>
      <Input
        id={`doc-${k}`}
        type={type}
        value={form[k] ?? ''}
        onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
        aria-invalid={errors[k] ? true : undefined}
      />
      {errors[k] ? <p className="text-xs text-destructive">{errors[k]}</p> : null}
    </div>
  );

  if (!editable) {
    const rows: [string, string | null | undefined][] = [
      ['documentDate', formatDate(doc.documentDate)],
      doc.servicePeriodStart && doc.serviceDate
        ? ['servicePeriod', `${formatDate(doc.servicePeriodStart)} – ${formatDate(doc.serviceDate)}`]
        : ['serviceDate', doc.serviceDate ? formatDate(doc.serviceDate) : null],
      ['dueDate', doc.dueDate && !doc.prepaidAt ? formatDate(doc.dueDate) : null],
      ['prepaidAt', doc.prepaidAt ? [formatDate(doc.prepaidAt), doc.prepaidVia].filter(Boolean).join(' · ') : null],
      ['paymentTerm', doc.prepaidAt ? null : doc.paymentTermText],
      ['subject', doc.subject],
      ['customerReference', doc.customerReference],
      ['warehouse', doc.warehouse ? (warehouses.find((w) => w['@id'] === doc.warehouse)?.name ?? null) : null],
    ];
    return (
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">{t('sales.header')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            {rows
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="text-muted-foreground">{t(k === 'customerReference' && isPurchaseType(doc.type) ? 'purchase.field_reference' : `sales.field_${k}`)}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
          </dl>
          {doc.introText ? <p className="whitespace-pre-line">{doc.introText}</p> : null}
          {doc.closingText ? <p className="whitespace-pre-line">{doc.closingText}</p> : null}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle className="text-base">{t('sales.header')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="space-y-1 sm:col-span-2">
            <Label>{t(isPurchaseType(doc.type) ? 'purchase.supplier' : 'sales.customer')}</Label>
            <CustomerCombobox
              value={form.customer}
              onChange={(v) => setForm((f) => ({ ...f, customer: v ?? f.customer }))}
              className="w-full"
              vendorsOnly={isPurchaseType(doc.type)}
              aria-label={t(isPurchaseType(doc.type) ? 'purchase.supplier' : 'sales.customer')}
            />
            {errors.customer ? <p className="text-xs text-destructive">{errors.customer}</p> : null}
          </div>
          {field('documentDate', 'date')}
          {field('servicePeriodStart', 'date')}
          {field('serviceDate', 'date')}
          {form.servicePeriodStart ? <p className="-mt-1 text-xs text-muted-foreground sm:col-span-2">{t('sales.service_period_hint')}</p> : null}
          {doc.type === 'invoice' || doc.type === 'credit_note' ? field('dueDate', 'date') : null}
          <div className="space-y-1">
            <Label>{t('sales.field_paymentTerm')}</Label>
            <Select value={form.paymentTerm ?? 'none'} onValueChange={(v) => setForm((f) => ({ ...f, paymentTerm: v === 'none' ? null : v }))}>
              <SelectTrigger aria-label={t('sales.field_paymentTerm')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t('sales.no_payment_term')}</SelectItem>
                {paymentTerms.map((p) => (
                  <SelectItem key={p['@id']} value={p['@id'] ?? ''}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {warehouses.length > 1 || (warehouses.length === 1 && doc.warehouse) ? (
            <div className="space-y-1">
              <Label>{t('sales.field_warehouse')}</Label>
              <Select value={form.warehouse ?? 'default'} onValueChange={(v) => setForm((f) => ({ ...f, warehouse: v === 'default' ? null : v }))}>
                <SelectTrigger aria-label={t('sales.field_warehouse')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">{t('sales.warehouse_default')}</SelectItem>
                  {warehouses.map((w) => (
                    <SelectItem key={w['@id']} value={w['@id']}>
                      {w.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {t(isPurchaseType(doc.type) ? 'purchase.warehouse_hint' : doc.type === 'invoice' ? 'sales.warehouse_hint_invoice' : 'sales.warehouse_hint_delivery_note')}
              </p>
              {errors.warehouse ? <p className="text-xs text-destructive">{errors.warehouse}</p> : null}
            </div>
          ) : null}
          {doc.type === 'invoice' ? (
            <>
              {field('prepaidAt', 'date')}
              {field('prepaidVia')}
              <p className="text-xs text-muted-foreground sm:col-span-2">{t('sales.prepaid_hint')}</p>
            </>
          ) : null}
          {field('subject')}
          {field('customerReference')}
          {(['introText', 'closingText'] as const).map((k) => (
            <div key={k} className="space-y-1 sm:col-span-2">
              <Label htmlFor={`doc-${k}`}>{t(`sales.field_${k}`)}</Label>
              <Textarea id={`doc-${k}`} rows={2} value={form[k] ?? ''} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} />
            </div>
          ))}
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" disabled={!dirty || saving} title={dirty ? undefined : t('sales.nothing_changed')}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {t('action.save')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function AddressCard({ doc, editable, onSaved }: { doc: Doc; editable: boolean; onSaved: () => void }) {
  const { t } = useTranslation();
  const initial = useMemo(
    () => Object.fromEntries(ADDRESS_FIELDS.map((k) => [k, doc.billingAddress?.[k] ?? ''])) as Record<string, string>,
    [doc],
  );
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const dirty = ADDRESS_FIELDS.some((k) => form[k] !== initial[k]);

  const save = async () => {
    setSaving(true);
    try {
      const billingAddress = Object.fromEntries(ADDRESS_FIELDS.map((k) => [k, form[k].trim() === '' ? null : form[k].trim()]));
      await api.patch(`/business_documents/${idOf(doc['@id'])}`, { billingAddress }, MERGE_PATCH);
      onSaved();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('sales.action_failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t(isPurchaseType(doc.type) ? 'purchase.address' : 'sales.billing_address')}</CardTitle>
      </CardHeader>
      <CardContent>
        {editable ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {ADDRESS_FIELDS.map((k) => (
              <Input
                key={k}
                aria-label={t(`sales.address_${k}`)}
                placeholder={t(`sales.address_${k}`)}
                value={form[k]}
                onChange={(e) => setForm((f) => ({ ...f, [k]: k === 'country' ? e.target.value.toUpperCase() : e.target.value }))}
              />
            ))}
            <Button type="submit" size="sm" disabled={!dirty || saving} title={dirty ? undefined : t('sales.nothing_changed')}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {t('action.save')}
            </Button>
          </form>
        ) : (
          <address className="whitespace-pre-line text-sm not-italic">
            {ADDRESS_FIELDS.map((k) => doc.billingAddress?.[k])
              .filter(Boolean)
              .join('\n') || t('sales.no_address')}
          </address>
        )}
      </CardContent>
    </Card>
  );
}

function LineRow({
  line,
  currency,
  editable,
  taxCodes,
  suggested,
  onSaved,
}: {
  line: Line;
  currency: string;
  editable: boolean;
  taxCodes: Row<TaxCodeJsonld>[];
  suggested: string[];
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const initial = {
    name: line.name,
    quantity: showDecimal(line.quantity),
    unit: line.unit,
    unitPriceNet: showDecimal(line.unitPriceNet, 2),
    discountPercent: showDecimal(line.discountPercent),
    taxCode: line.taxCode ?? '',
  };
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const lineId = line.id ?? idOf(line['@id']);

  const save = async (next = form) => {
    const patch: Record<string, unknown> = {};
    for (const k of Object.keys(next) as (keyof typeof next)[]) {
      if (next[k] === initial[k]) continue;
      const v = next[k];
      patch[k] = ['quantity', 'unitPriceNet', 'discountPercent'].includes(k) ? (v === '' ? (k === 'discountPercent' ? null : '0') : decimalInput(v)) : v || null;
    }
    if (!Object.keys(patch).length) return;
    setError(null);
    try {
      await api.patch(`/business_document_lines/${lineId}`, patch, MERGE_PATCH);
      onSaved();
    } catch (err) {
      setError(apiErrorText(err) ?? t('sales.action_failed'));
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/business_document_lines/${lineId}`);
      onSaved();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('sales.action_failed'));
    }
  };

  const codeLabel = (iri: string | null | undefined) => {
    const c = taxCodes.find((x) => x['@id'] === iri);
    return c ? `${c.code} · ${c.name}` : line.taxRatePercent != null ? `${showDecimal(line.taxRatePercent)} %` : '';
  };

  if (!editable) {
    return (
      <TableRow>
        <TableCell colSpan={line.lineType === 'text' ? 7 : 1}>
          <span className={line.lineType === 'text' ? 'font-medium' : undefined}>{line.name}</span>
          {line.sku ? <span className="ml-2 font-mono text-xs text-muted-foreground">{line.sku}</span> : null}
          {line.description ? <p className="whitespace-pre-line text-xs text-muted-foreground">{line.description}</p> : null}
        </TableCell>
        {line.lineType === 'item' ? (
          <>
            <TableCell className="text-right tabular-nums">{showDecimal(line.quantity)}</TableCell>
            <TableCell>{t(`sales.unit_${line.unit}`, { defaultValue: line.unit })}</TableCell>
            <TableCell className="text-right tabular-nums">{showDecimal(line.unitPriceNet, 2)}</TableCell>
            <TableCell className="text-right tabular-nums">{line.discountPercent ? `${showDecimal(line.discountPercent)} %` : ''}</TableCell>
            <TableCell className="text-xs">{codeLabel(line.taxCode)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatMoney(line.netMinor, currency)}</TableCell>
          </>
        ) : null}
      </TableRow>
    );
  }

  const input = (k: 'quantity' | 'unitPriceNet' | 'discountPercent', label: string) => (
    <Input
      className="h-8 text-right tabular-nums"
      inputMode="decimal"
      aria-label={label}
      value={form[k]}
      onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
      onBlur={() => void save()}
    />
  );

  const suggestedCodes = taxCodes.filter((c) => suggested.includes(c['@id'] ?? ''));
  const otherCodes = taxCodes.filter((c) => !suggested.includes(c['@id'] ?? ''));

  return (
    <>
      <TableRow className="align-top">
        <TableCell colSpan={line.lineType === 'text' ? 7 : 1}>
          <Input
            className="h-8"
            aria-label={t('sales.line_name')}
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            onBlur={() => void save()}
          />
          {line.sku ? <span className="font-mono text-xs text-muted-foreground">{line.sku}</span> : null}
        </TableCell>
        {line.lineType === 'item' ? (
          <>
            <TableCell>{input('quantity', t('sales.quantity'))}</TableCell>
            <TableCell>
              <Select
                value={form.unit}
                onValueChange={(v) => {
                  const next = { ...form, unit: v };
                  setForm(next);
                  void save(next);
                }}
              >
                <SelectTrigger className="h-8" aria-label={t('sales.unit')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set([...UNITS, form.unit])].map((u) => (
                    <SelectItem key={u} value={u}>
                      {t(`sales.unit_${u}`, { defaultValue: u })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </TableCell>
            <TableCell>{input('unitPriceNet', t('sales.unit_price'))}</TableCell>
            <TableCell>{input('discountPercent', t('sales.discount'))}</TableCell>
            <TableCell>
              <Select
                value={form.taxCode || undefined}
                onValueChange={(v) => {
                  const next = { ...form, taxCode: v };
                  setForm(next);
                  void save(next);
                }}
              >
                <SelectTrigger className="h-8" aria-label={t('sales.tax_code')}>
                  <SelectValue placeholder={t('sales.pick_tax_code')}>{codeLabel(form.taxCode)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {suggestedCodes.length ? (
                    <SelectGroup>
                      <SelectLabel>{t('sales.suggested')}</SelectLabel>
                      {suggestedCodes.map((c) => (
                        <SelectItem key={c['@id']} value={c['@id'] ?? ''}>
                          {c.code} · {c.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ) : null}
                  <SelectGroup>
                    {suggestedCodes.length ? <SelectLabel>{t('sales.other_codes')}</SelectLabel> : null}
                    {otherCodes.map((c) => (
                      <SelectItem key={c['@id']} value={c['@id'] ?? ''}>
                        {c.code} · {c.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </TableCell>
            <TableCell className="pt-4 text-right tabular-nums">{formatMoney(line.netMinor, currency)}</TableCell>
          </>
        ) : null}
        <TableCell>
          <Button variant="ghost" size="icon" className="size-8" aria-label={t('action.delete')} title={t('action.delete')} onClick={() => void remove()}>
            <Trash2 className="size-4" />
          </Button>
        </TableCell>
      </TableRow>
      {error ? (
        <TableRow>
          <TableCell colSpan={8} className="pt-0 text-xs text-destructive">
            {error}
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}
