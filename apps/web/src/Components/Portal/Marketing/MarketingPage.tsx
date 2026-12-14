import { useCallback, useEffect, useState } from 'react';
import { Mail, MessageCircle, Plus, Send, Smartphone } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { useHasFeature } from '../Modules/features';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Notice, PageHeader, Panel, RowMenu } from '../UI/ui';

type Channel = 'EMAIL' | 'SMS' | 'WHATSAPP';
interface Campaign {
  id: string;
  name: string;
  channel: Channel;
  segmentKey: string | null;
  subject: string | null;
  body: string;
  status: 'DRAFT' | 'SENT' | 'CANCELLED';
  sentAt: string | null;
  recipientCount: number;
  failedCount: number;
  unsubscribed: number;
  createdAt: string;
}
interface Audience {
  agreed: number;
  reachable: number;
  withoutAddress: number;
  limit: number;
}
type Form = { id: string | null; name: string; channel: Channel; segmentKey: string; subject: string; body: string };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const CHANNEL: Record<Channel, { label: string; icon: typeof Mail; feature: string }> = {
  EMAIL: { label: 'Email', icon: Mail, feature: 'marketing.basic' },
  SMS: { label: 'SMS', icon: Smartphone, feature: 'marketing.sms' },
  WHATSAPP: { label: 'WhatsApp', icon: MessageCircle, feature: 'marketing.whatsapp' },
};

/** Phase 7: offers by email (SMS and WhatsApp once a provider is connected), only to customers who agreed. */
export const MarketingPage = () => {
  const { tenantId } = useTenantBranch();
  const email = useHasFeature('marketing.basic');
  const sms = useHasFeature('marketing.sms');
  const whatsapp = useHasFeature('marketing.whatsapp');
  const has: Record<Channel, boolean> = { EMAIL: !!email, SMS: !!sms, WHATSAPP: !!whatsapp };
  const any = email || sms || whatsapp;
  const [rows, setRows] = useState<Campaign[] | null>(null);
  const [groups, setGroups] = useState<{ key: string | null; name: string; members: number }[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [audience, setAudience] = useState<(Audience & { key: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!tenantId || !any) return;
    dfApi<Campaign[]>('get', '/campaigns', tenantId)
      .then(setRows)
      .catch((e: unknown) => setError(errText(e)));
  }, [tenantId, any]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!tenantId || !any) return;
    dfApi<{ key: string | null; name: string; members: number }[]>('get', '/customer-segments', tenantId)
      .then((g) => setGroups(g.filter((x) => x.key)))
      .catch(() => setGroups([]));
  }, [tenantId, any]);
  const audienceKey = form && has[form.channel] ? `${form.channel}|${form.segmentKey}` : null;
  useEffect(() => {
    if (!tenantId || !audienceKey) return;
    const [channel, segmentKey] = audienceKey.split('|');
    let live = true;
    const t = setTimeout(() => {
      dfApi<Audience>('get', `/campaigns/audience?channel=${channel}${segmentKey ? `&segmentKey=${segmentKey}` : ''}`, tenantId)
        .then((a) => live && setAudience({ ...a, key: audienceKey }))
        .catch(() => undefined);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [tenantId, audienceKey]);
  const shown = audience && audience.key === audienceKey ? audience : null;

  const save = async () => {
    if (!form || !tenantId) return;
    const body = { name: form.name, channel: form.channel, segmentKey: form.segmentKey || null, subject: form.channel === 'EMAIL' ? form.subject : null, body: form.body };
    try {
      await (form.id ? dfApi('put', `/campaigns/${form.id}`, tenantId, body) : dfApi('post', '/campaigns', tenantId, body));
      setForm(null);
      load();
    } catch (e) {
      setError(errText(e));
    }
  };
  const send = async (c: Campaign) => {
    if (!tenantId) return;
    let a: Audience;
    try {
      a = await dfApi<Audience>('get', `/campaigns/audience?channel=${c.channel}${c.segmentKey ? `&segmentKey=${c.segmentKey}` : ''}`, tenantId);
    } catch (e) {
      return setError(errText(e));
    }
    if (!window.confirm(`Send "${c.name}" to ${a.reachable} customers now? Once sent it cannot be taken back.`)) return;
    try {
      const r = await dfApi<{ sent: number; failed: number }>('post', `/campaigns/${c.id}/send`, tenantId);
      setNotice(`Sent to ${r.sent} customers${r.failed ? `; ${r.failed} could not be sent` : ''}.`);
      load();
    } catch (e) {
      setError(errText(e));
    }
  };
  const cancel = async (c: Campaign) => {
    if (!tenantId || !window.confirm(`Cancel the draft "${c.name}"?`)) return;
    try {
      await dfApi('post', `/campaigns/${c.id}/cancel`, tenantId);
      load();
    } catch (e) {
      setError(errText(e));
    }
  };
  const groupName = (k: string | null) => (k ? (groups.find((g) => g.key === k)?.name ?? k) : 'Everyone who agreed');
  const firstChannel = (Object.keys(CHANNEL) as Channel[]).find((c) => has[c]) ?? 'EMAIL';

  return (
    <div className="ui-page">
      <PageHeader
        title="Marketing"
        description="Send offers to customers who agreed to hear from you. Every email has a link to stop them."
        actions={
          any ? (
            <button type="button" className="btn btn-primary" onClick={() => setForm({ id: null, name: '', channel: firstChannel, segmentKey: '', subject: '', body: 'Hello {name},\n\n' })}>
              <Plus size={16} /> New campaign
            </button>
          ) : undefined
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && (
        <Notice tone="success" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {any === false && <EmptyState icon={Mail} title="Marketing is not part of your plan" text="Add Advanced Marketing on the Modules page to send offers by email." />}
      {any && (sms || whatsapp) && (
        <Notice tone="info">SMS and WhatsApp campaigns can be written and saved now. They can be sent once an SMS or WhatsApp provider account is connected to DineFlow.</Notice>
      )}
      {any && (
        <Panel title="Campaigns" flush>
          {rows && rows.length === 0 ? (
            <EmptyState icon={Send} title="No campaigns yet" text="Write your first offer. Only customers who agreed to offers will get it." />
          ) : (
            <table className="ui-table" data-testid="campaigns-table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Channel</th>
                  <th>Who</th>
                  <th>Status</th>
                  <th className="num">Sent to</th>
                  <th className="num">Stopped</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows?.map((c) => {
                  const Icon = CHANNEL[c.channel].icon;
                  return (
                    <tr key={c.id} className={c.status === 'CANCELLED' ? 'muted' : undefined}>
                      <td>
                        <strong>{c.name}</strong>
                        {c.subject && <div className="muted">{c.subject}</div>}
                      </td>
                      <td>
                        <Icon size={14} /> {CHANNEL[c.channel].label}
                      </td>
                      <td>{groupName(c.segmentKey)}</td>
                      <td>
                        {c.status === 'SENT' ? <Badge tone="success">Sent {c.sentAt ? new Date(c.sentAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</Badge> : c.status === 'DRAFT' ? <Badge tone="warning">Draft</Badge> : <Badge>Cancelled</Badge>}
                      </td>
                      <td className="num">
                        {c.status === 'SENT' ? c.recipientCount - c.failedCount : '–'}
                        {c.failedCount > 0 && <div className="muted">{c.failedCount} failed</div>}
                      </td>
                      <td className="num">{c.status === 'SENT' ? c.unsubscribed : '–'}</td>
                      <td className="num">
                        {c.status === 'DRAFT' && (
                          <>
                            <button type="button" className="btn btn-success btn-sm" disabled={c.channel !== 'EMAIL'} title={c.channel !== 'EMAIL' ? 'Needs a connected provider' : undefined} onClick={() => void send(c)}>
                              Send
                            </button>{' '}
                            <RowMenu
                              items={[
                                { label: 'Edit', onClick: () => setForm({ id: c.id, name: c.name, channel: c.channel, segmentKey: c.segmentKey ?? '', subject: c.subject ?? '', body: c.body }) },
                                { label: 'Cancel draft', danger: true, onClick: () => void cancel(c) },
                              ]}
                            />
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>
      )}
      <Drawer
        open={!!form}
        title={form?.id ? 'Edit campaign' : 'New campaign'}
        description="Saved as a draft. You send it from the list."
        onClose={() => setForm(null)}
        footer={
          <button type="button" className="btn btn-primary" disabled={!form?.name.trim() || !form.body.trim() || (form.channel === 'EMAIL' && !form.subject.trim())} onClick={() => void save()}>
            Save draft
          </button>
        }
      >
        {form && (
          <>
            <FieldRow>
              <Field label="Name (only you see it)">
                <input maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Field>
              <Field label="Channel">
                <select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value as Channel })}>
                  {(Object.keys(CHANNEL) as Channel[])
                    .filter((c) => has[c])
                    .map((c) => (
                      <option key={c} value={c}>
                        {CHANNEL[c].label}
                      </option>
                    ))}
                </select>
              </Field>
            </FieldRow>
            <Field label="Who gets it" hint={shown ? `${shown.reachable} customers will get it. ${shown.withoutAddress ? `${shown.withoutAddress} agreed but have no ${form.channel === 'EMAIL' ? 'email address' : 'phone number'}.` : ''}` : undefined}>
              <select value={form.segmentKey} onChange={(e) => setForm({ ...form, segmentKey: e.target.value })}>
                <option value="">Everyone who agreed to offers</option>
                {groups.map((g) => (
                  <option key={g.key!} value={g.key!}>
                    {g.name} ({g.members})
                  </option>
                ))}
              </select>
            </Field>
            {form.channel === 'EMAIL' && (
              <Field label="Subject" wide>
                <input maxLength={150} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
              </Field>
            )}
            <Field label="Message" hint="{name} becomes the customer's first name." wide>
              <textarea rows={8} maxLength={form.channel === 'EMAIL' ? 4000 : 640} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </div>
  );
};
