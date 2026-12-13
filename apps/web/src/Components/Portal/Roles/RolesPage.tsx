import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_ROLE_PERMISSIONS, Permission, type StaffRole } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useWorkspace } from '../Workspace/workspace-context';
import { Badge, ErrorBanner, Field, Loading, Notice, PageHeader, Panel, Tabs } from '../UI/ui';
import { errorText } from '../UI/format';
import type { RolePermissions } from './roles-api';
import '../Vouchers/Vouchers.scss';

/** Plain names for every permission, grouped as staff think of them. */
const GROUPS: { title: string; items: [Permission, string][] }[] = [
  {
    title: 'Till',
    items: [
      [Permission.ORDER_TAKE, 'Take orders'],
      [Permission.ORDER_VOID_BEFORE_SEND, 'Remove items before they go to the kitchen'],
      [Permission.ORDER_VOID_AFTER_SEND, 'Void items after they went to the kitchen'],
      [Permission.DISCOUNT_APPLY, 'Give discounts'],
      [Permission.PRICE_OVERRIDE, 'Change a price'],
      [Permission.PAYMENT_TAKE, 'Take payments'],
      [Permission.REFUND_ISSUE, 'Refund'],
      [Permission.DRAWER_OPEN_NO_SALE, 'Open the cash drawer without a sale'],
      [Permission.SHIFT_OPEN_CLOSE, 'Open and close shifts'],
      [Permission.TAX_INVOICE_REQUEST, 'Print a tax invoice'],
      [Permission.KITCHEN_BUMP, 'Mark kitchen orders done'],
    ],
  },
  {
    title: 'Back office',
    items: [
      [Permission.REPORTS_VIEW, 'See sales reports'],
      [Permission.MENU_MANAGE, 'Change the menu'],
      [Permission.STAFF_MANAGE, 'Add and change staff'],
      [Permission.TERMINAL_MANAGE, 'Set up tills'],
      [Permission.SETTINGS_MANAGE, 'Change restaurant settings'],
      [Permission.AUDIT_VIEW, 'See the audit log'],
      [Permission.MARKETPLACE_VIEW, 'See modules and add-ons'],
      [Permission.MARKETPLACE_REQUEST, 'Ask for add-ons (may cost money)'],
    ],
  },
  {
    title: 'Customers, promotions and loyalty',
    items: [
      [Permission.CUSTOMER_VIEW, 'See customers'],
      [Permission.CUSTOMER_MANAGE, 'Add and change customers'],
      [Permission.CUSTOMER_EXPORT, 'Export customers (personal data)'],
      [Permission.PROMOTION_MANAGE, 'Make promotions'],
      [Permission.PROMOTION_APPROVE, 'Approve promotions'],
      [Permission.LOYALTY_MANAGE, 'Change loyalty rules and points'],
      [Permission.LOYALTY_APPROVE, 'Approve large point changes'],
    ],
  },
  {
    title: 'Vouchers',
    items: [
      [Permission.VOUCHER_VIEW, 'See vouchers'],
      [Permission.VOUCHER_MANAGE, 'Make campaigns and issue vouchers'],
      [Permission.VOUCHER_BULK_GENERATE, 'Make many vouchers at once'],
      [Permission.VOUCHER_CANCEL, 'Cancel vouchers'],
      [Permission.VOUCHER_EXPORT, 'Export and print voucher codes'],
      [Permission.VOUCHER_REDEEM, 'Take vouchers on the till'],
      [Permission.VOUCHER_SELL, 'Sell gift vouchers on the till'],
      [Permission.VOUCHER_OVERRIDE, 'Manager override, correct balances, decide on flagged uses'],
      [Permission.VOUCHER_REPORTS, 'See voucher reports'],
    ],
  },
  {
    title: 'Corporate',
    items: [
      [Permission.CORPORATE_MANAGE, 'Companies, agreements, employees and allowances'],
      [Permission.CORPORATE_SETTLE, 'Company money and statements, check money rules'],
    ],
  },
];

/** Permissions that let someone see or move money or personal data: shown with a warning badge. */
const SENSITIVE = new Set<string>([
  Permission.REFUND_ISSUE,
  Permission.DRAWER_OPEN_NO_SALE,
  Permission.PRICE_OVERRIDE,
  Permission.STAFF_MANAGE,
  Permission.SETTINGS_MANAGE,
  Permission.CUSTOMER_EXPORT,
  Permission.MARKETPLACE_REQUEST,
  Permission.VOUCHER_EXPORT,
  Permission.VOUCHER_OVERRIDE,
  Permission.CORPORATE_SETTLE,
]);

const EDITABLE: StaffRole[] = ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'CASHIER', 'WAITER', 'KITCHEN'];
const title = (r: string) => r.charAt(0) + r.slice(1).toLowerCase();

/**
 * What each role may do. Owners (and admins, for roles below them) tick and
 * untick permissions. Tills pick up the change at their next sync.
 */
export function RolesPage() {
  const { tenantId, role: myRole } = useWorkspace();
  const [rows, setRows] = useState<RolePermissions[] | null>(null);
  const [tab, setTab] = useState<StaffRole>('MANAGER');
  const [draft, setDraft] = useState<{ role: string; permissions: Set<string>; maxDiscountPercent: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canEdit = myRole === 'OWNER' || (myRole === 'ADMIN' && tab !== 'ADMIN');

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<RolePermissions[]>('get', '/role-permissions', tenantId)
      .then(setRows)
      .catch((e: unknown) => setError(errorText(e)));
  }, [tenantId]);
  useEffect(load, [load]);

  const current = rows?.find((r) => r.role === tab) ?? null;
  const shown = useMemo(() => {
    if (draft && draft.role === tab) return draft;
    if (!current) return null;
    return { role: tab, permissions: new Set(current.permissions), maxDiscountPercent: current.maxDiscountPercent };
  }, [draft, current, tab]);
  const changed = !!draft && draft.role === tab && !!current && (draft.maxDiscountPercent !== current.maxDiscountPercent || draft.permissions.size !== current.permissions.length || current.permissions.some((p) => !draft.permissions.has(p)));
  const defaults = DEFAULT_ROLE_PERMISSIONS[tab];

  const toggle = (p: string) => {
    if (!shown) return;
    const next = new Set(shown.permissions);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    setDraft({ role: tab, permissions: next, maxDiscountPercent: shown.maxDiscountPercent });
  };

  const save = async (body: { permissions: string[]; maxDiscountPercent: number }, done: string) => {
    if (!tenantId) return;
    setSaving(true);
    try {
      await dfApi('put', `/role-permissions/${tab}`, tenantId, body);
      setDraft(null);
      setNotice(done);
      load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow="Staff"
        title="Roles and permissions"
        description="What each role may do in this restaurant. The owner can always do everything. Tills pick up a change at their next sync."
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && (
        <Notice tone="success" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {!rows ? (
        !error && <Loading />
      ) : (
        <Panel flush>
          <div className="ui-panel-body">
            <Tabs
              value={tab}
              onChange={(r) => {
                setTab(r);
                setDraft(null);
              }}
              items={EDITABLE.map((r) => ({ id: r, label: title(r) }))}
            />
          </div>
          {shown && (
            <div className="ui-panel-body" data-testid="role-permissions">
              {!canEdit && <Notice tone="info">Only the owner can change this role.</Notice>}
              {current && current.version === 0 && <p className="cust-sub">This role uses DineFlow&apos;s starting permissions.</p>}
              {GROUPS.map((g) => (
                <fieldset key={g.title} className="role-group" disabled={!canEdit || saving}>
                  <legend>{g.title}</legend>
                  {g.items.map(([p, label]) => (
                    <label key={p} className="role-perm">
                      <input type="checkbox" checked={shown.permissions.has(p)} onChange={() => toggle(p)} /> {label}{' '}
                      {SENSITIVE.has(p) && <Badge tone="warning">money or personal data</Badge>}
                      {shown.permissions.has(p) !== defaults.permissions.includes(p) && <Badge tone="info">changed from start</Badge>}
                    </label>
                  ))}
                </fieldset>
              ))}
              <Field label="Largest discount without a manager's PIN (%)">
                <input
                  inputMode="numeric"
                  disabled={!canEdit || saving}
                  value={String(shown.maxDiscountPercent)}
                  onChange={(e) => setDraft({ role: tab, permissions: shown.permissions, maxDiscountPercent: Math.min(100, Number(e.target.value.replace(/\D/g, '') || '0')) })}
                />
              </Field>
              {canEdit && (
                <div className="ui-toolbar">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!changed || saving}
                    onClick={() => void save({ permissions: [...shown.permissions], maxDiscountPercent: shown.maxDiscountPercent }, `${title(tab)} permissions saved.`)}
                  >
                    Save
                  </button>
                  <button type="button" className="btn btn-outline" disabled={!changed || saving} onClick={() => setDraft(null)}>
                    Undo changes
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={saving}
                    onClick={() =>
                      window.confirm(`Put the ${title(tab)} role back to DineFlow's starting permissions?`) &&
                      void save({ permissions: [...defaults.permissions], maxDiscountPercent: defaults.maxDiscountPercent }, `${title(tab)} is back to the starting permissions.`)
                    }
                  >
                    Back to starting permissions
                  </button>
                </div>
              )}
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
