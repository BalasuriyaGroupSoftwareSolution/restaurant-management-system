import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { FeatureKey } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { FeatureGate } from '../Modules/FeatureGate';
import { ErrorBanner, Loading } from '../UI/ui';
import { day, errorText, money } from '../UI/format';
import { qrSvg } from './qr';
import { code128Svg } from './barcode';
import type { Voucher } from './vouchers-api';
import './Vouchers.scss';

interface Sheet {
  tenantName: string;
  campaign: { id: string; name: string; kind: 'DISCOUNT' | 'STORED_VALUE'; description: string | null; partialUse: boolean; minBillMinor: number };
  vouchers: Voucher[];
}

/**
 * A printable sheet of vouchers: name, value, code, a QR code and a barcode
 * the till's scanner reads. Printing is logged like an export. Codes are
 * money: keep printed sheets safe.
 */
export const VoucherPrintPage = () => (
  <FeatureGate feature={FeatureKey.VOUCHER_EXPORT} name="Voucher export and printing">
    <PrintSheet />
  </FeatureGate>
);

function PrintSheet() {
  const [params] = useSearchParams();
  const { tenantId, currency } = useTenantBranch();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [withBarcode, setWithBarcode] = useState(true);

  useEffect(() => {
    if (!tenantId) return;
    const ids = params.get('ids');
    const body = { campaignId: params.get('campaignId') ?? undefined, batchId: params.get('batchId') ?? undefined, ids: ids ? ids.split(',') : undefined };
    dfApi<Sheet>('post', '/vouchers/print', tenantId, body)
      .then(setSheet)
      .catch((e: unknown) => setError(errorText(e)));
  }, [tenantId, params]);

  const cards = useMemo(
    () =>
      (sheet?.vouchers ?? []).map((v) => ({
        v,
        qr: qrSvg(v.qrPayload, 3),
        barcode: code128Svg(v.code, 2, 50),
      })),
    [sheet],
  );

  if (error) return <ErrorBanner error={error} />;
  if (!sheet) return <Loading />;
  const gift = sheet.campaign.kind === 'STORED_VALUE';

  return (
    <div>
      <div className="voucher-print-bar">
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          <Printer size={16} /> Print {cards.length} vouchers
        </button>
        <label>
          <input type="checkbox" checked={withBarcode} onChange={(e) => setWithBarcode(e.target.checked)} /> Barcode as well as QR code
        </label>
        <Link to={`/vouchers/campaigns/${sheet.campaign.id}`}>Back to the campaign</Link>
        <span className="voucher-money-note">These codes are worth money. Keep printed sheets safe; cancel a lost voucher in Cloud.</span>
      </div>
      <div className="voucher-sheet" data-testid="voucher-sheet">
        {cards.map(({ v, qr, barcode }) => (
          <div className="voucher-card" key={v.id}>
            <h3>{sheet.tenantName}</h3>
            <div className="voucher-card-qr" dangerouslySetInnerHTML={{ __html: qr }} />
            <div>{sheet.campaign.name}</div>
            {gift && <div className="voucher-card-value">{money(v.initialMinor, currency)}</div>}
            <div className="voucher-card-code" data-testid="voucher-card-code">
              {v.displayCode}
            </div>
            <div className="voucher-card-small">
              {v.expiresOn ? `Valid until ${day(v.expiresOn)}. ` : ''}
              {gift && !sheet.campaign.partialUse ? 'Use in one visit; no change given. ' : ''}
              {sheet.campaign.minBillMinor ? `Bill of ${money(sheet.campaign.minBillMinor, currency)} or more. ` : ''}
              Not exchangeable for cash.
            </div>
            {withBarcode && <div className="voucher-card-barcode" dangerouslySetInnerHTML={{ __html: barcode }} />}
          </div>
        ))}
      </div>
    </div>
  );
}
