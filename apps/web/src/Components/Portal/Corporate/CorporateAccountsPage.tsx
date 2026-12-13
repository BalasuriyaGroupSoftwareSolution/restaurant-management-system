import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, Plus } from 'lucide-react';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { FeatureGate } from '../Modules/FeatureGate';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Loading, PageHeader, Panel, Tabs } from '../UI/ui';
import { day, errorText, money, toMinor } from '../UI/format';
import { SETTLEMENT_TONE, type Account, type Settlement } from './corporate-api';
import { useMyPermissions } from '../Roles/roles-api';
import '../Vouchers/Vouchers.scss';
import '../Customers/Customers.scss';

const EMPTY = { name: '', contactName: '', email: '', phone: '', address: '', tin: '', creditLimit: '', notes: '' };

/**
 * Corporate: companies that pay for their employees' meals with vouchers,
 * and the statements sent to them. Prepaid money a company pays in is held
 * for it (a liability), not counted as sales.
 */
export const CorporateAccountsPage = () => (
  <FeatureGate feature={FeatureKey.VOUCHER_CORPORATE} name="Corporate vouchers">
    <Accounts />
  </FeatureGate>
);

function Accounts() {
  const { tenantId, currency } = useTenantBranch();
  const canManage = useMyPermissions()?.has(Permission.CORPORATE_MANAGE) ?? false;
  const navigate = useNavigate();
  const [tab, setTab] = useState<'COMPANIES' | 'STATEMENTS'>('COMPANIES');
  const [rows, setRows] = useState<Account[] | null>(null);
  const [statements, setStatements] = useState<Settlement[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<typeof EMPTY | null>(null);

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<Account[]>('get', '/corporate/accounts', tenantId)
      .then(setRows)
      .catch((e: unknown) => setError(errorText(e)));
    // Statements need corporate.settle; a manager without it just sees none.
    dfApi<Settlement[]>('get', '/corporate/settlements', tenantId)
      .then(setStatements)
      .catch(() => setStatements([]));
  }, [tenantId]);
  useEffect(load, [load]);

  const save = async () => {
    if (!form || !tenantId) return;
    try {
      const a = await dfApi<Account>('post', '/corporate/accounts', tenantId, {
        name: form.name.trim(),
        contactName: form.contactName.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        tin: form.tin.trim() || null,
        creditLimitMinor: form.creditLimit.trim() ? toMinor(form.creditLimit) : null,
        notes: form.notes.trim() || null,
      });
      setForm(null);
      navigate(`/corporate/accounts/${a.id}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="ui-page">
      <PageHeader
        title="Corporate"
        description="Companies whose employees eat here on the company. Each company has one or more agreements: prepaid, pay later, a monthly allowance, or amounts for chosen employees."
        actions={
          canManage && (
            <button type="button" className="btn btn-primary" onClick={() => setForm({ ...EMPTY })}>
              <Plus size={16} /> Add company
            </button>
          )
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Panel flush>
        <div className="ui-panel-body">
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { id: 'COMPANIES', label: 'Companies', count: rows?.length },
              { id: 'STATEMENTS', label: 'Statements', count: statements?.length },
            ]}
          />
        </div>
        {tab === 'COMPANIES' &&
          (!rows ? (
            <Loading />
          ) : rows.length === 0 ? (
            <EmptyState icon={Building2} title="No companies yet" text="Add a company, then an agreement for how it pays." />
          ) : (
            <table className="ui-table" data-testid="corporate-accounts">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Contact</th>
                  <th className="num">Agreements</th>
                  <th className="num">Credit limit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link className="strong" to={`/corporate/accounts/${a.id}`}>
                        {a.name}
                      </Link>
                      {a.tin && <div className="cust-sub">TIN {a.tin}</div>}
                    </td>
                    <td>
                      {a.contactName ?? '—'}
                      {a.email && <div className="cust-sub">{a.email}</div>}
                    </td>
                    <td className="num">
                      {a.activeAgreements ?? 0} active / {a.agreements ?? 0}
                    </td>
                    <td className="num">{a.creditLimitMinor === null ? 'None' : money(a.creditLimitMinor, currency)}</td>
                    <td>
                      <Badge tone={a.status === 'ACTIVE' ? 'success' : 'neutral'}>{a.status.toLowerCase()}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        {tab === 'STATEMENTS' &&
          (!statements ? (
            <Loading />
          ) : statements.length === 0 ? (
            <EmptyState title="No statements yet" text="Make a statement from an agreement's page at the end of the month." />
          ) : (
            <table className="ui-table" data-testid="corporate-statements">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Company</th>
                  <th>Period</th>
                  <th className="num">Billed</th>
                  <th className="num">From prepaid</th>
                  <th className="num">To pay</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {statements.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link to={`/corporate/agreements/${s.agreementId}`} className="strong">
                        {s.number}
                      </Link>
                    </td>
                    <td>
                      {s.accountName}
                      <div className="cust-sub">{s.agreementName}</div>
                    </td>
                    <td>
                      {day(s.periodFrom)} to {day(s.periodTo)}
                    </td>
                    <td className="num">{money(s.billedMinor, currency)}</td>
                    <td className="num">{money(s.prepaidAppliedMinor, currency)}</td>
                    <td className="num">
                      {money(s.dueMinor, currency)}
                      {s.dueOn && s.status === 'ISSUED' && <div className="cust-sub">due {day(s.dueOn)}</div>}
                    </td>
                    <td>
                      <Badge tone={SETTLEMENT_TONE[s.status]}>{s.status.toLowerCase()}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
      </Panel>

      <Drawer
        open={form !== null}
        title="Add company"
        onClose={() => setForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!form || form.name.trim().length < 2} onClick={() => void save()}>
              Add company
            </button>
          </>
        }
      >
        {form && (
          <>
            <Field label="Company name">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Hotel Lanka (Pvt) Ltd" />
            </Field>
            <FieldRow>
              <Field label="Contact person">
                <input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
              </Field>
              <Field label="Phone">
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Email for statements">
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Address">
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </Field>
            <FieldRow>
              <Field label="TIN / VAT number (optional)">
                <input value={form.tin} onChange={(e) => setForm({ ...form, tin: e.target.value })} />
              </Field>
              <Field label="Credit limit (optional)" hint="For pay-later agreements: most the company may owe.">
                <input inputMode="decimal" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} />
              </Field>
            </FieldRow>
            <Field label="Notes">
              <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </div>
  );
}
