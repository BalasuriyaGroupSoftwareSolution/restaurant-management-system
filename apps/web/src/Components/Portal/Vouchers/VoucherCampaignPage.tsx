import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download, Plus, Printer, Search } from 'lucide-react';
import { FeatureKey } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { FeatureGate } from '../Modules/FeatureGate';
import { useHasFeature } from '../Modules/features';
import { Badge, DetailList, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Loading, Notice, PageHeader, Panel, RowMenu, StatCard, StatGrid, Toolbar } from '../UI/ui';
import { day, dayTime, errorText, money, toMinor } from '../UI/format';
import { downloadCsv, KIND_TEXT, OFFLINE_TEXT, STATUS_TONE, type CampaignDetail, type Voucher, type VoucherDetail } from './vouchers-api';
import './Vouchers.scss';
import '../Customers/Customers.scss';

const VOUCHER_TONE: Record<string, 'success' | 'neutral' | 'warning' | 'danger' | 'info'> = { ACTIVE: 'success', REDEEMED: 'neutral', EXPIRED: 'warning', CANCELLED: 'danger' };
const LEDGER_TEXT: Record<string, string> = { ISSUE: 'Issued', REDEEM: 'Used', REVERSE: 'Given back (refund)', ADJUST: 'Corrected', EXPIRE: 'Expired', CANCEL: 'Cancelled', FORFEIT: 'Lost (one visit only)' };

export const VoucherCampaignPage = () => (
  <FeatureGate feature={FeatureKey.VOUCHER_BASIC} name="Vouchers">
    <CampaignDetailView />
  </FeatureGate>
);

function CampaignDetailView() {
  const { id = '' } = useParams();
  const { tenantId, currency } = useTenantBranch();
  const bulk = useHasFeature(FeatureKey.VOUCHER_BULK_GENERATION);
  const canExport = useHasFeature(FeatureKey.VOUCHER_EXPORT);
  const [c, setC] = useState<CampaignDetail | null>(null);
  const [list, setList] = useState<{ total: number; items: Voucher[] } | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [issue, setIssue] = useState<{ value: string; issuedTo: string; expiresOn: string; note: string } | null>(null);
  const [generate, setGenerate] = useState<{ count: string; value: string; expiresOn: string; label: string } | null>(null);
  const [open, setOpen] = useState<VoucherDetail | null>(null);
  const [newCode, setNewCode] = useState<Voucher | null>(null);
  const m = (n: number | null | undefined) => money(n ?? 0, currency);

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<CampaignDetail>('get', `/vouchers/campaigns/${id}`, tenantId)
      .then(setC)
      .catch((e: unknown) => setError(errorText(e)));
  }, [tenantId, id]);
  const loadList = useCallback(() => {
    if (!tenantId) return;
    const q = new URLSearchParams({ campaignId: id, limit: '200' });
    if (search.trim()) q.set('search', search.trim());
    if (status) q.set('status', status);
    dfApi<{ total: number; items: Voucher[] }>('get', `/vouchers?${q}`, tenantId)
      .then(setList)
      .catch((e: unknown) => setError(errorText(e)));
  }, [tenantId, id, search, status]);
  useEffect(load, [load]);
  useEffect(loadList, [loadList]);

  const run = async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work();
      if (done) setNotice(done);
      load();
      loadList();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const setCampaignStatus = (to: 'ACTIVE' | 'PAUSED' | 'ENDED') =>
    run(() => dfApi('post', `/vouchers/campaigns/${id}/status`, tenantId, { status: to }), `Campaign is now ${to.toLowerCase()}.`);

  const doIssue = async () => {
    if (!issue || !tenantId) return;
    try {
      const v = await dfApi<Voucher>('post', `/vouchers/campaigns/${id}/issue`, tenantId, {
        valueMinor: issue.value.trim() ? toMinor(issue.value) : null,
        issuedTo: issue.issuedTo.trim() || null,
        expiresOn: issue.expiresOn || null,
        note: issue.note.trim() || null,
      });
      setIssue(null);
      setNewCode(v);
      load();
      loadList();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const doGenerate = async () => {
    if (!generate || !tenantId) return;
    const count = Number(generate.count);
    try {
      const r = await dfApi<{ batch: { id: string; generated: number } }>('post', `/vouchers/campaigns/${id}/generate`, tenantId, {
        count,
        valueMinor: generate.value.trim() ? toMinor(generate.value) : null,
        expiresOn: generate.expiresOn || null,
        label: generate.label.trim() || null,
      });
      setGenerate(null);
      setNotice(`${r.batch?.generated ?? count} vouchers made. Export them as CSV or print them below.`);
      load();
      loadList();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const openVoucher = (v: Voucher) =>
    dfApi<VoucherDetail>('get', `/vouchers/${v.id}`, tenantId)
      .then(setOpen)
      .catch((e: unknown) => setError(errorText(e)));

  const cancelVoucher = async (v: Voucher) => {
    const reason = window.prompt(`Cancel ${v.displayCode}? It can no longer be used on any till. Give a reason:`);
    if (!reason || reason.trim().length < 3) return;
    await run(() => dfApi('post', `/vouchers/${v.id}/cancel`, tenantId, { reason }), `${v.displayCode} cancelled.`);
    setOpen(null);
  };

  const adjustVoucher = async (v: Voucher) => {
    const value = window.prompt(`New balance for ${v.displayCode} (now ${m(v.balanceMinor)}):`);
    if (value === null) return;
    const minor = toMinor(value);
    if (minor === null) return setError('That is not an amount');
    const reason = window.prompt('Why is the balance changed? (kept in the audit log)');
    if (!reason || reason.trim().length < 3) return;
    await run(() => dfApi('post', `/vouchers/${v.id}/adjust`, tenantId, { balanceMinor: minor, reason }), 'Balance corrected.');
    setOpen(null);
  };

  const bulkCancel = async (batchId?: string) => {
    const reason = window.prompt(`Cancel every unused voucher in this ${batchId ? 'batch' : 'campaign'}? Used ones are left alone. Give a reason:`);
    if (!reason || reason.trim().length < 3) return;
    await run(async () => {
      const r = await dfApi<{ cancelled: number }>('post', '/vouchers/bulk-cancel', tenantId, { campaignId: batchId ? undefined : id, batchId, reason });
      setNotice(`${r.cancelled} vouchers cancelled.`);
    });
  };

  const exportCsv = (batchId?: string) =>
    tenantId && downloadCsv(`/vouchers/export.csv?${new URLSearchParams(batchId ? { batchId } : { campaignId: id })}`, tenantId, 'vouchers.csv').catch((e: unknown) => setError(errorText(e)));

  if (!c) return <div className="ui-page">{error ? <ErrorBanner error={error} /> : <Loading />}</div>;
  const gift = c.kind === 'STORED_VALUE';

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow="Vouchers"
        title={c.name}
        description={c.description ?? undefined}
        actions={
          <>
            {c.status !== 'ACTIVE' && c.status !== 'ENDED' && (
              <button type="button" className="btn btn-primary" onClick={() => void setCampaignStatus('ACTIVE')}>
                Make active
              </button>
            )}
            {c.status === 'ACTIVE' && (
              <button type="button" className="btn btn-outline" onClick={() => void setCampaignStatus('PAUSED')}>
                Pause
              </button>
            )}
            {c.status !== 'ENDED' && c.status !== 'DRAFT' && (
              <button type="button" className="btn btn-outline" onClick={() => window.confirm('End this campaign? Its vouchers stop working on every till.') && void setCampaignStatus('ENDED')}>
                End
              </button>
            )}
          </>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && <Notice tone="success" onClose={() => setNotice(null)}>{notice}</Notice>}
      {newCode && (
        <Notice tone="success" onClose={() => setNewCode(null)}>
          Voucher issued: <strong data-testid="new-voucher-code">{newCode.displayCode}</strong> worth {m(newCode.balanceMinor)}. Write it down or print it now.{' '}
          <Link to={`/vouchers/print?ids=${newCode.id}`}>Print it</Link>
        </Notice>
      )}

      <StatGrid>
        <StatCard label="Issued" value={String(c.counts.issued)} hint={`${c.counts.unused} not used yet`} />
        <StatCard label="Used" value={String(c.counts.used)} hint={`${c.counts.usedUp} used up`} />
        {gift && <StatCard label="Value issued" value={m(c.counts.faceValueMinor)} />}
        {gift && <StatCard label="Value not used yet" value={m(c.counts.outstandingMinor)} hint="Owed to customers until used or expired (a liability)." />}
        <StatCard label="Cancelled / expired" value={`${c.counts.cancelled} / ${c.counts.expired}`} />
      </StatGrid>

      <Panel title="Rules">
        <DetailList
          items={[
            { label: 'Status', value: <Badge tone={STATUS_TONE[c.status]}>{c.status.toLowerCase()}</Badge> },
            { label: 'Type', value: KIND_TEXT[c.kind] },
            ...(gift ? [{ label: 'Value', value: c.faceValueMinor ? m(c.faceValueMinor) : 'Set when issuing' }, { label: 'What is left after a visit', value: c.partialUse ? 'Stays on the voucher' : 'Is lost (one visit)' }] : []),
            ...(c.promotion ? [{ label: 'Promotion', value: <Link to={`/promotions/all/${c.promotion.id}`}>{c.promotion.name}</Link> }] : []),
            ...(c.agreement ? [{ label: 'Company agreement', value: <Link to={`/corporate/agreements/${c.agreement.id}`}>{`${c.agreement.accountName ?? ''} · ${c.agreement.name}`}</Link> }] : []),
            { label: 'Valid', value: `${c.startsOn ? day(c.startsOn) : 'Now'} to ${c.expiresOn ? day(c.expiresOn) : 'no end'}` },
            { label: 'Smallest bill', value: c.minBillMinor ? m(c.minBillMinor) : 'Any' },
            { label: 'Most per visit', value: c.maxPerVisitMinor ? m(c.maxPerVisitMinor) : 'No limit' },
            { label: 'Times it can be used', value: c.maxUses ?? 'Until the value runs out' },
            { label: 'Offline', value: `${OFFLINE_TEXT[c.offlinePolicy]}${c.offlinePolicy === 'LIMITED' ? ` (${m(c.offlineLimitMinor)})` : ''}` },
            { label: 'On a refund', value: c.reverseOnRefund ? 'Value goes back to the voucher' : 'Stays used' },
            ...(c.kind === 'STORED_VALUE' ? [{ label: 'Sold on the till', value: c.tillSale ? 'Yes (online only)' : 'No' }] : []),
          ]}
        />
      </Panel>

      {c.batches.length > 0 && (
        <Panel title="Batches" flush>
          <table className="ui-table">
            <thead>
              <tr>
                <th>Made</th>
                <th>Label</th>
                <th className="num">Vouchers</th>
                <th>Valid until</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {c.batches.map((b) => (
                <tr key={b.id}>
                  <td>{dayTime(b.createdAt)}</td>
                  <td>{b.label ?? '—'}</td>
                  <td className="num">{b.generated}</td>
                  <td>{b.expiresOn ? day(b.expiresOn) : '—'}</td>
                  <td>
                    <RowMenu
                      items={[
                        ...(canExport ? [{ label: 'Export CSV', onClick: () => void exportCsv(b.id) }, { label: 'Print sheet', onClick: () => window.open(`/vouchers/print?batchId=${b.id}`, '_blank') }] : []),
                        { label: 'Cancel unused', danger: true, onClick: () => void bulkCancel(b.id) },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      <Panel
        title="Vouchers"
        flush
        actions={
          <>
            {c.status === 'ACTIVE' && (
              <button type="button" className="btn btn-primary" onClick={() => setIssue({ value: '', issuedTo: '', expiresOn: '', note: '' })}>
                <Plus size={16} /> Issue one
              </button>
            )}
            {c.status === 'ACTIVE' && bulk && (
              <button type="button" className="btn btn-outline" onClick={() => setGenerate({ count: '100', value: '', expiresOn: '', label: '' })}>
                Make many
              </button>
            )}
            {canExport && (
              <>
                <button type="button" className="btn btn-outline" onClick={() => void exportCsv()}>
                  <Download size={16} /> CSV
                </button>
                <Link className="btn btn-outline" to={`/vouchers/print?campaignId=${c.id}`} target="_blank">
                  <Printer size={16} /> Print
                </Link>
              </>
            )}
          </>
        }
      >
        {c.status === 'DRAFT' && (
          <div className="ui-panel-body">
            <Notice>Check the rules above, then press Make active to issue vouchers.</Notice>
          </div>
        )}
        <div className="ui-panel-body">
          <Toolbar>
            <label className="ui-search">
              <Search size={16} />
              <input aria-label="Search vouchers" placeholder="Code, name or note" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <select aria-label="Voucher status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Any status</option>
              <option value="UNUSED">Not used</option>
              <option value="ACTIVE">Can be used</option>
              <option value="REDEEMED">Used up</option>
              <option value="EXPIRED">Expired</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </Toolbar>
        </div>
        {!list ? (
          <Loading />
        ) : list.items.length === 0 ? (
          <EmptyState title="No vouchers" text={c.status === 'ACTIVE' ? 'Issue one, or make many at once.' : undefined} />
        ) : (
          <table className="ui-table" data-testid="voucher-list">
            <thead>
              <tr>
                <th>Code</th>
                <th>For</th>
                <th>Status</th>
                {gift && <th className="num">Value</th>}
                {gift && <th className="num">Left</th>}
                <th className="num">Uses</th>
                <th>Valid until</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.items.map((v) => (
                <tr key={v.id}>
                  <td>
                    <button type="button" className="link-btn mono" onClick={() => void openVoucher(v)}>
                      {v.displayCode}
                    </button>
                  </td>
                  <td>{v.issuedTo ?? '—'}</td>
                  <td>
                    <Badge tone={VOUCHER_TONE[v.status] ?? 'neutral'}>{v.status.toLowerCase()}</Badge>
                  </td>
                  {gift && <td className="num">{m(v.initialMinor)}</td>}
                  {gift && <td className="num">{m(v.balanceMinor)}</td>}
                  <td className="num">
                    {v.usesCount}
                    {v.maxUses ? ` / ${v.maxUses}` : ''}
                  </td>
                  <td>{v.expiresOn ? day(v.expiresOn) : '—'}</td>
                  <td>
                    <RowMenu
                      items={[
                        { label: 'Details', onClick: () => void openVoucher(v) },
                        ...(gift && v.status === 'ACTIVE' ? [{ label: 'Correct balance', onClick: () => void adjustVoucher(v) }] : []),
                        ...(v.status === 'ACTIVE' ? [{ label: 'Cancel', danger: true, onClick: () => void cancelVoucher(v) }] : []),
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {list && list.total > list.items.length && <div className="ui-panel-body cust-sub">Showing {list.items.length} of {list.total}. Search to find others.</div>}
        {c.counts.unused > 0 && (
          <div className="ui-panel-body">
            <button type="button" className="btn btn-outline" onClick={() => void bulkCancel()}>
              Cancel all unused vouchers
            </button>
          </div>
        )}
      </Panel>

      <Drawer
        open={issue !== null}
        title="Issue a voucher"
        description="One voucher with its own code. For many at once, use Make many."
        onClose={() => setIssue(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setIssue(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void doIssue()}>
              Issue voucher
            </button>
          </>
        }
      >
        {issue && (
          <>
            {gift && (
              <Field label="Value" hint={c.faceValueMinor ? `Leave empty for ${m(c.faceValueMinor)}.` : 'Required: this campaign has no set value.'}>
                <input inputMode="decimal" value={issue.value} onChange={(e) => setIssue({ ...issue, value: e.target.value })} />
              </Field>
            )}
            <Field label="Given to (optional)" hint="A name to find it again. Not printed.">
              <input value={issue.issuedTo} onChange={(e) => setIssue({ ...issue, issuedTo: e.target.value })} />
            </Field>
            <Field label="Valid until (optional)">
              <input type="date" value={issue.expiresOn} onChange={(e) => setIssue({ ...issue, expiresOn: e.target.value })} />
            </Field>
            <Field label="Note (optional)" hint="For example the payment reference when a customer bought it.">
              <input value={issue.note} onChange={(e) => setIssue({ ...issue, note: e.target.value })} />
            </Field>
            {gift && <Notice tone="warning">A sold gift voucher is money owed to the customer until it is used. Record the payment as a gift voucher sale (a liability), not as food sales.</Notice>}
          </>
        )}
      </Drawer>

      <Drawer
        open={generate !== null}
        title="Make many vouchers"
        description="Each gets its own random code. Your plan sets how many you can make at once and per month."
        onClose={() => setGenerate(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setGenerate(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!generate || !(Number(generate.count) > 0)} onClick={() => void doGenerate()}>
              Make {generate?.count || 0} vouchers
            </button>
          </>
        }
      >
        {generate && (
          <>
            <FieldRow>
              <Field label="How many">
                <input inputMode="numeric" value={generate.count} onChange={(e) => setGenerate({ ...generate, count: e.target.value.replace(/\D/g, '') })} />
              </Field>
              {gift && (
                <Field label="Value of each" hint={c.faceValueMinor ? `Empty: ${m(c.faceValueMinor)}` : undefined}>
                  <input inputMode="decimal" value={generate.value} onChange={(e) => setGenerate({ ...generate, value: e.target.value })} />
                </Field>
              )}
            </FieldRow>
            <FieldRow>
              <Field label="Valid until (optional)">
                <input type="date" value={generate.expiresOn} onChange={(e) => setGenerate({ ...generate, expiresOn: e.target.value })} />
              </Field>
              <Field label="Label (optional)" hint="For example: Hotel Lanka order, Dec 2026">
                <input value={generate.label} onChange={(e) => setGenerate({ ...generate, label: e.target.value })} />
              </Field>
            </FieldRow>
          </>
        )}
      </Drawer>

      <Drawer open={open !== null} wide title={open ? `Voucher ${open.displayCode}` : ''} onClose={() => setOpen(null)}>
        {open && (
          <>
            <DetailList
              items={[
                { label: 'Status', value: <Badge tone={VOUCHER_TONE[open.status] ?? 'neutral'}>{open.status.toLowerCase()}</Badge> },
                ...(gift ? [{ label: 'Value', value: m(open.initialMinor) }, { label: 'Left', value: m(open.balanceMinor) }] : []),
                { label: 'Uses', value: `${open.usesCount}${open.maxUses ? ` of ${open.maxUses}` : ''}` },
                { label: 'Given to', value: open.issuedTo ?? '—' },
                { label: 'Valid until', value: open.expiresOn ? day(open.expiresOn) : 'No end' },
                ...(open.cancelReason ? [{ label: 'Cancelled because', value: open.cancelReason }] : []),
                { label: 'Issued', value: dayTime(open.createdAt) },
              ]}
            />
            {gift && (
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>What</th>
                    <th className="num">Amount</th>
                    <th className="num">Left after</th>
                  </tr>
                </thead>
                <tbody>
                  {open.ledger.map((l) => (
                    <tr key={l.id}>
                      <td>{dayTime(l.occurredAt)}</td>
                      <td>
                        {LEDGER_TEXT[l.type] ?? l.type}
                        {l.note && <div className="cust-sub">{l.note}</div>}
                      </td>
                      <td className="num">{m(l.amountMinor)}</td>
                      <td className="num">{m(l.balanceAfterMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {!gift && open.discountUses.length > 0 && <p className="cust-sub">Used on {open.discountUses.length} bills.</p>}
            {open.status === 'ACTIVE' && (
              <Toolbar>
                {gift && (
                  <button type="button" className="btn btn-outline" onClick={() => void adjustVoucher(open)}>
                    Correct balance
                  </button>
                )}
                <button type="button" className="btn btn-outline" onClick={() => void cancelVoucher(open)}>
                  Cancel voucher
                </button>
              </Toolbar>
            )}
          </>
        )}
      </Drawer>
    </div>
  );
}
