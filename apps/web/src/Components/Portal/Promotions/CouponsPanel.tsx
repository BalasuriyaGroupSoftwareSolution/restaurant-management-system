import { useCallback, useEffect, useState } from 'react';
import { Copy, Ticket } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Notice, Panel, RowMenu, type Tone } from '../UI/ui';
import { day, money } from '../UI/format';

interface Coupon {
  id: string;
  code: string;
  customerId: string | null;
  customerName: string | null;
  maxUses: number;
  expiresOn: string | null;
  state: 'ACTIVE' | 'USED' | 'EXPIRED' | 'VOID';
  uses: number;
  discountMinor: number;
  flagged: number;
  note: string | null;
}

const TONE: Record<Coupon['state'], Tone> = { ACTIVE: 'success', USED: 'neutral', EXPIRED: 'neutral', VOID: 'danger' };
const STATE: Record<Coupon['state'], string> = { ACTIVE: 'Can be used', USED: 'Used up', EXPIRED: 'Expired', VOID: 'Cancelled' };

/** Unique coupon codes of one promotion: make a batch, see each code's uses, cancel one. */
export function CouponsPanel({ tenantId, promotionId, currency, canEdit, endsOn }: { tenantId: string; promotionId: string; currency: string; canEdit: boolean; endsOn: string | null }) {
  const [rows, setRows] = useState<Coupon[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<string[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ count: '10', prefix: '', maxUses: '1', expiresOn: '', note: '' });

  const load = useCallback(() => {
    dfApi<Coupon[]>('get', `/promotions/${promotionId}/coupons`, tenantId)
      .then(setRows)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [tenantId, promotionId]);
  useEffect(load, [load]);

  const issue = async () => {
    setBusy(true);
    try {
      const r = await dfApi<{ codes: string[] }>('post', `/promotions/${promotionId}/coupons`, tenantId, {
        count: Number(form.count),
        prefix: form.prefix.trim() || undefined,
        maxUses: Number(form.maxUses),
        expiresOn: form.expiresOn || undefined,
        note: form.note.trim() || undefined,
      });
      setMade(r.codes);
      setOpen(false);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (c: Coupon) => {
    if (!window.confirm(`Cancel code ${c.code}? It stops working on every till at their next update.`)) return;
    try {
      await dfApi('post', `/coupons/${c.id}/void`, tenantId);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const active = rows?.filter((r) => r.state === 'ACTIVE').length ?? 0;
  const used = rows?.reduce((s, r) => s + r.uses, 0) ?? 0;

  return (
    <Panel
      title="Coupon codes"
      description={rows ? `${rows.length} codes, ${active} can be used, ${used} uses so far. Each code works only as many times as allowed; a till that was offline and used one too often is flagged.` : undefined}
      actions={
        canEdit && (
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(true)}>
            <Ticket size={16} />
            Make codes
          </button>
        )
      }
      flush
    >
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {made && (
        <Notice tone="success" onClose={() => setMade(null)}>
          {made.length} new code(s): <span className="strong">{made.slice(0, 20).join(', ')}</span>
          {made.length > 20 && ' …'}{' '}
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void navigator.clipboard?.writeText(made.join('\n'))}>
            <Copy size={14} />
            Copy all
          </button>
        </Notice>
      )}
      {rows && rows.length === 0 ? (
        <EmptyState icon={Ticket} title="No codes yet" text="Make a batch of codes to hand out, or one code for one customer." />
      ) : (
        rows && (
          <table className="ui-table" data-testid="coupon-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>For</th>
                <th className="num">Used</th>
                <th>Until</th>
                <th>State</th>
                <th className="num">Discount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 500).map((c) => (
                <tr key={c.id}>
                  <td className="strong">{c.code}</td>
                  <td>{c.customerName ?? 'Anyone'}</td>
                  <td className="num">
                    {c.uses} / {c.maxUses}
                    {c.flagged > 0 && <div className="cust-sub">{c.flagged} flagged</div>}
                  </td>
                  <td>{c.expiresOn ? day(c.expiresOn) : (endsOn ? day(endsOn) : 'No end')}</td>
                  <td>
                    <Badge tone={TONE[c.state]}>{STATE[c.state]}</Badge>
                  </td>
                  <td className="num">{money(c.discountMinor, currency)}</td>
                  <td className="num">{canEdit && c.state !== 'VOID' && <RowMenu items={[{ label: 'Cancel code', danger: true, onClick: () => void cancel(c) }]} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}
      <Drawer
        open={open}
        title="Make coupon codes"
        description="Codes are made at random from letters and digits that are hard to mix up. Each one can be used only as many times as you allow."
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !(Number(form.count) >= 1 && Number(form.count) <= 1000)} onClick={() => void issue()}>
              Make codes
            </button>
          </>
        }
      >
        <FieldRow>
          <Field label="How many codes" hint="1 to 1000.">
            <input aria-label="How many codes" inputMode="numeric" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value.replace(/\D/g, '') })} />
          </Field>
          <Field label="Uses per code">
            <input aria-label="Uses per code" inputMode="numeric" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value.replace(/\D/g, '') })} />
          </Field>
        </FieldRow>
        <FieldRow>
          <Field label="Start of each code (optional)" hint="e.g. BDAY gives BDAY-7KQ2MX.">
            <input aria-label="Start of code" maxLength={12} value={form.prefix} onChange={(e) => setForm({ ...form, prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />
          </Field>
          <Field label="Last day (optional)" hint={endsOn ? `The promotion ends ${day(endsOn)}.` : undefined}>
            <input aria-label="Last day" type="date" value={form.expiresOn} max={endsOn ?? undefined} onChange={(e) => setForm({ ...form, expiresOn: e.target.value })} />
          </Field>
        </FieldRow>
        <Field label="Note (optional)" hint="e.g. Flyers for the Galle Road opening.">
          <input aria-label="Coupon note" maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
      </Drawer>
    </Panel>
  );
}
