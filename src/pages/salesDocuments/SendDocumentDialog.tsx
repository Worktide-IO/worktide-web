import { useTranslation } from 'react-i18next';
import { Loader2, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { apiErrorText } from '@/lib/erpSettings';

type Mailbox = { id: string; name: string; address: string | null };
type EmailDraft = { to: string; subject: string; body: string; channels: Mailbox[] };

/**
 * Sends a posted document with its archived PDF through one of the
 * workspace's mailboxes. The server pre-fills recipient, subject and text;
 * everything stays editable. Mounted only while open, so every opening
 * starts from a fresh draft.
 */
export function SendDocumentDialog({
  documentId,
  fileName,
  open,
  onOpenChange,
  onSent,
}: {
  documentId: string;
  fileName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSent: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const [channel, setChannel] = useState('');
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    api
      .get<EmailDraft>(`/business_documents/${documentId}/email`)
      .then(({ data }) => {
        if (!alive) return;
        setDraft(data);
        setChannel(data.channels[0]?.id ?? '');
        setTo(data.to);
        setCc('');
        setSubject(data.subject);
        setBody(data.body);
      })
      .catch((err) => {
        if (!alive) return;
        toast.error(apiErrorText(err) ?? t('sales.send_failed'));
        onOpenChange(false);
      });
    return () => {
      alive = false;
    };
  }, [open, documentId, onOpenChange, t]);

  const noMailbox = draft !== null && draft.channels.length === 0;
  const missing = !channel || !to.trim() || !subject.trim() || !body.trim();

  const send = async () => {
    setSending(true);
    try {
      await api.post(`/business_documents/${documentId}/email`, {
        channel: `/v1/channels/${channel}`,
        to: to.trim(),
        cc: cc
          .split(/[,;\s]+/)
          .map((a) => a.trim())
          .filter(Boolean),
        subject,
        body,
      });
      toast.success(t('sales.send_queued', { to: to.trim() }));
      onOpenChange(false);
      onSent();
    } catch (err) {
      toast.error(apiErrorText(err) ?? t('sales.send_failed'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (sending ? null : onOpenChange(o))}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('sales.send_title')}</DialogTitle>
          <DialogDescription>{t('sales.send_attachment', { file: fileName })}</DialogDescription>
        </DialogHeader>
        {draft === null ? (
          <div className="space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : noMailbox ? (
          <p className="text-sm text-muted-foreground">
            {t('sales.send_no_mailbox')}{' '}
            <Link to="/sources" className="underline">
              {t('sales.send_setup_mailbox')}
            </Link>
          </p>
        ) : (
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="send-channel">{t('sales.send_from')}</Label>
              <Select value={channel} onValueChange={setChannel}>
                <SelectTrigger id="send-channel" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {draft.channels.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.address ? `${c.name} <${c.address}>` : c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="send-to">{t('sales.send_to')}</Label>
              <Input id="send-to" type="email" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="send-cc">{t('sales.send_cc')}</Label>
              <Input id="send-cc" value={cc} placeholder={t('sales.send_cc_hint')} onChange={(e) => setCc(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="send-subject">{t('sales.send_subject')}</Label>
              <Input id="send-subject" value={subject} maxLength={250} onChange={(e) => setSubject(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="send-body">{t('sales.send_body')}</Label>
              <Textarea id="send-body" rows={9} value={body} onChange={(e) => setBody(e.target.value)} />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={sending} onClick={() => onOpenChange(false)}>
            {t('action.cancel')}
          </Button>
          <Button
            disabled={draft === null || noMailbox || missing || sending}
            title={draft !== null && !noMailbox && missing ? t('sales.send_missing') : undefined}
            onClick={() => void send()}
          >
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            {t('sales.send')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
