import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ticket } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { Badge, EmptyState, ErrorBanner, Loading, PageHeader, Panel } from '../UI/ui';
import { day, money } from '../UI/format';
import '../Customers/Customers.scss';

interface Row {
  id: string;
  name: string;
  status: string;
  couponCode: string | null;
  uniqueCoupons: boolean;
  endsOn: string | null;
  issued: number;
  voided: number;
  codesUsed: number;
  uses: number;
  discountMinor: number;
  flagged: number;
}

/** Coupon usage: every promotion with a code, how many codes were made and used, and what they cost. */
export const CouponReportPage = () => {
  const { tenantId, currency } = useTenantBranch();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!tenantId) return;
    dfApi<Row[]>('get', '/coupons/report', tenantId)
      .then(setRows)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [tenantId]);

  return (
    <div className="ui-page">
      <PageHeader title="Coupons" description="Promotions that need a coupon code: one shared code, or unique codes made for customers. Uses count paid orders; a refund gives a use back. Flagged uses came from a till that was offline and went over a limit." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Panel flush>
        {!rows ? (
          <Loading />
        ) : rows.length === 0 ? (
          <EmptyState icon={Ticket} title="No coupon promotions" text="Create a promotion and give it a coupon code, or choose unique codes." />
        ) : (
          <table className="ui-table" data-testid="coupon-report">
            <thead>
              <tr>
                <th>Promotion</th>
                <th>Code</th>
                <th className="num">Codes made</th>
                <th className="num">Codes used</th>
                <th className="num">Uses</th>
                <th className="num">Discount given</th>
                <th>Ends</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to={`/promotions/all/${r.id}`} className="strong">
                      {r.name}
                    </Link>
                    <div className="cust-sub">{r.status.toLowerCase()}</div>
                  </td>
                  <td>{r.uniqueCoupons ? <Badge tone="gold">Unique codes</Badge> : r.couponCode}</td>
                  <td className="num">
                    {r.uniqueCoupons ? r.issued : '—'}
                    {r.voided > 0 && <div className="cust-sub">{r.voided} cancelled</div>}
                  </td>
                  <td className="num">{r.uniqueCoupons ? r.codesUsed : '—'}</td>
                  <td className="num">
                    {r.uses}
                    {r.flagged > 0 && <div className="cust-sub">{r.flagged} flagged</div>}
                  </td>
                  <td className="num">{money(r.discountMinor, currency)}</td>
                  <td>{r.endsOn ? day(r.endsOn) : 'No end'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
};
