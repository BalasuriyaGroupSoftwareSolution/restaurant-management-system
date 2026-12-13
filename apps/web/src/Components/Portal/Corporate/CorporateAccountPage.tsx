import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus, Upload } from 'lucide-react';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { FeatureGate } from '../Modules/FeatureGate';
import { useHasFeature } from '../Modules/features';
import { Badge, DetailList, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Loading, Notice, PageHeader, Panel, RowMenu } from '../UI/ui';
import { day, errorText, money, toMinor } from '../UI/format';
import { MODEL_SHORT, MODEL_TEXT, UNUSED_TEXT, type Account, type Agreement, type AgreementModel, type Employee } from './corporate-api';
import { useMyPermissions } from '../Roles/roles-api';
import '../Vouchers/Vouchers.scss';
import '../Customers/Customers.scss';

const AGREEMENT_TONE: Record<Agreement['status'], 'neutral' | 'success' | 'warning'> = { DRAFT: 'neutral', ACTIVE: 'success', SUSPENDED: 'warning', ENDED: 'neutral' };

interface AgreementForm {
  name: string;
  model: AgreementModel;
  startsOn: string;
  endsOn: string;
  billingBasis: Agreement['billingBasis'];
  paymentTermsDays: string;
  unusedValuePolicy: Agreement['unusedValuePolicy'];
  allowance: string;
  allowanceCarryOver: boolean;
  creditLimit: string;
}

export const CorporateAccountPage = () => (
  <FeatureGate feature={FeatureKey.VOUCHER_CORPORATE} name="Corporate vouchers">
    <AccountView />
  </FeatureGate>
);

function AccountView() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { tenantId, currency } = useTenantBranch();
  const perms = useMyPermissions();
  const canManage = perms?.has(Permission.CORPORATE_MANAGE) ?? false;
  const employeesOn = useHasFeature(FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION) && canManage;
  const [a, setA] = useState<(Account & { agreements: Agreement[]; activeEmployees: number }) | null>(null);
  const [employees, setEmployees] = useState<Employee[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<AgreementForm | null>(null);
  const [person, setPerson] = useState<{ id?: string; employeeRef: string; name: string; phone: string; email: string } | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const m = (n: number | null) => (n === null ? 'None' : money(n, currency));

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<Account & { agreements: Agreement[]; activeEmployees: number }>('get', `/corporate/accounts/${id}`, tenantId)
      .then(setA)
      .catch((e: unknown) => setError(errorText(e)));
    if (employeesOn)
      dfApi<Employee[]>('get', `/corporate/accounts/${id}/employees`, tenantId)
        .then(setEmployees)
        .catch(() => setEmployees([]));
  }, [tenantId, id, employeesOn]);
  useEffect(load, [load]);

  const run = async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work();
      if (done) setNotice(done);
      load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const saveAgreement = async () => {
    if (!form || !tenantId) return;
    try {
      const created = await dfApi<Agreement>('post', `/corporate/accounts/${id}/agreements`, tenantId, {
        name: form.name.trim(),
        model: form.model,
        startsOn: form.startsOn || null,
        endsOn: form.endsOn || null,
        billingBasis: form.billingBasis,
        paymentTermsDays: Number(form.paymentTermsDays || '30'),
        unusedValuePolicy: form.unusedValuePolicy,
        allowanceMinor: form.model === 'MONTHLY_ALLOWANCE' ? toMinor(form.allowance) : null,
        allowanceCarryOver: form.model === 'MONTHLY_ALLOWANCE' ? form.allowanceCarryOver : false,
        creditLimitMinor: form.creditLimit.trim() ? toMinor(form.creditLimit) : null,
      });
      setForm(null);
      navigate(`/corporate/agreements/${created.id}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const savePerson = async () => {
    if (!person || !tenantId) return;
    const body = { employeeRef: person.employeeRef.trim(), name: person.name.trim(), phone: person.phone.trim() || null, email: person.email.trim() || null };
    await run(() => (person.id ? dfApi('put', `/corporate/accounts/${id}/employees/${person.id}`, tenantId, body) : dfApi('post', `/corporate/accounts/${id}/employees`, tenantId, body)), 'Employee saved.');
    setPerson(null);
  };

  const doImport = async () => {
    if (importing === null || !tenantId) return;
    try {
      const r = await dfApi<{ added: number; updated: number; errors: { row: number; message: string }[] }>('post', `/corporate/accounts/${id}/employees/import`, tenantId, { csv: importing });
      setImporting(null);
      setNotice(`${r.added} added, ${r.updated} updated.${r.errors.length ? ` ${r.errors.length} rows not imported: ${r.errors.slice(0, 5).map((e) => `row ${e.row}: ${e.message}`).join('; ')}` : ''}`);
      load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!a) return <div className="ui-page">{error ? <ErrorBanner error={error} /> : <Loading />}</div>;

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow="Corporate"
        title={a.name}
        actions={
          canManage && (
          <>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setForm({ name: '', model: 'PREPAID', startsOn: '', endsOn: '', billingBasis: 'REDEEMED_AMOUNT', paymentTermsDays: '30', unusedValuePolicy: 'KEEP_LIABILITY', allowance: '', allowanceCarryOver: false, creditLimit: '' })}
            >
              <Plus size={16} /> New agreement
            </button>
            <button type="button" className="btn btn-outline" onClick={() => void run(() => dfApi('post', `/corporate/accounts/${id}/status`, tenantId, { status: a.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }))}>
              {a.status === 'ACTIVE' ? 'Mark inactive' : 'Mark active'}
            </button>
          </>
          )
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && <Notice tone="success" onClose={() => setNotice(null)}>{notice}</Notice>}

      <Panel title="Company">
        <DetailList
          items={[
            { label: 'Status', value: <Badge tone={a.status === 'ACTIVE' ? 'success' : 'neutral'}>{a.status.toLowerCase()}</Badge> },
            { label: 'Contact', value: [a.contactName, a.phone, a.email].filter(Boolean).join(' · ') || '—' },
            { label: 'Address', value: a.address ?? '—' },
            { label: 'TIN', value: a.tin ?? '—' },
            { label: 'Credit limit', value: m(a.creditLimitMinor) },
            { label: 'Active employees', value: a.activeEmployees },
          ]}
        />
      </Panel>

      <Panel title="Agreements" flush>
        {a.agreements.length === 0 ? (
          <EmptyState title="No agreements" text="An agreement says how the company pays and what its vouchers allow." />
        ) : (
          <table className="ui-table" data-testid="corporate-agreements">
            <thead>
              <tr>
                <th>Agreement</th>
                <th>How it pays</th>
                <th>Dates</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {a.agreements.map((g) => (
                <tr key={g.id}>
                  <td>
                    <Link className="strong" to={`/corporate/agreements/${g.id}`}>
                      {g.name}
                    </Link>
                    {!g.rulesReviewedAt && <div className="cust-sub">Money rules not checked yet</div>}
                  </td>
                  <td>{MODEL_SHORT[g.model]}</td>
                  <td>
                    {g.startsOn ? day(g.startsOn) : 'Now'} to {g.endsOn ? day(g.endsOn) : 'no end'}
                  </td>
                  <td>
                    <Badge tone={AGREEMENT_TONE[g.status]}>{g.status.toLowerCase()}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {employeesOn && (
        <Panel
          title="Employees"
          description="For monthly allowances and amounts given to chosen employees. Import a CSV with columns: employee number, name, phone, email."
          flush
          actions={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setPerson({ employeeRef: '', name: '', phone: '', email: '' })}>
                <Plus size={16} /> Add
              </button>
              <button type="button" className="btn btn-outline" onClick={() => setImporting('')}>
                <Upload size={16} /> Import CSV
              </button>
            </>
          }
        >
          {!employees ? (
            <Loading />
          ) : employees.length === 0 ? (
            <EmptyState title="No employees yet" />
          ) : (
            <table className="ui-table" data-testid="corporate-employees">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Name</th>
                  <th>Contact</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {employees.map((e) => (
                  <tr key={e.id}>
                    <td className="mono">{e.employeeRef}</td>
                    <td>{e.name}</td>
                    <td>{[e.phone, e.email].filter(Boolean).join(' · ') || '—'}</td>
                    <td>
                      <Badge tone={e.status === 'ACTIVE' ? 'success' : 'neutral'}>{e.status.toLowerCase()}</Badge>
                    </td>
                    <td>
                      {e.status !== 'ERASED' && (
                        <RowMenu
                          items={[
                            { label: 'Edit', onClick: () => setPerson({ id: e.id, employeeRef: e.employeeRef, name: e.name, phone: e.phone ?? '', email: e.email ?? '' }) },
                            {
                              label: e.status === 'ACTIVE' ? 'Mark left the company' : 'Mark active',
                              onClick: () => void run(() => dfApi('put', `/corporate/accounts/${id}/employees/${e.id}`, tenantId, { employeeRef: e.employeeRef, name: e.name, status: e.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' })),
                            },
                            {
                              label: 'Erase personal details',
                              danger: true,
                              onClick: () =>
                                window.confirm(`Erase ${e.name}'s name and contact details? Their past voucher uses stay, without the name. This cannot be undone.`) &&
                                void run(() => dfApi('post', `/corporate/accounts/${id}/employees/${e.id}/erase`, tenantId), 'Personal details erased.'),
                            },
                          ]}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      <Drawer
        open={form !== null}
        wide
        title="New agreement"
        description="It starts as a draft. Someone who handles money checks its rules before it can be made active."
        onClose={() => setForm(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!form || form.name.trim().length < 2} onClick={() => void saveAgreement()}>
              Create agreement
            </button>
          </>
        }
      >
        {form && (
          <>
            <Field label="Name">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Staff lunches 2027" />
            </Field>
            <Field label="How the company pays">
              <select aria-label="Model" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value as AgreementModel })}>
                {(Object.keys(MODEL_TEXT) as AgreementModel[]).map((k) => (
                  <option key={k} value={k} disabled={(k === 'MONTHLY_ALLOWANCE' || k === 'EMPLOYEE_ALLOCATION') && !employeesOn}>
                    {MODEL_TEXT[k]}
                    {(k === 'MONTHLY_ALLOWANCE' || k === 'EMPLOYEE_ALLOCATION') && !employeesOn ? ' (not in your plan)' : ''}
                  </option>
                ))}
              </select>
            </Field>
            {form.model === 'MONTHLY_ALLOWANCE' && (
              <FieldRow>
                <Field label="Allowance per employee per month">
                  <input inputMode="decimal" value={form.allowance} onChange={(e) => setForm({ ...form, allowance: e.target.value })} placeholder="10000" />
                </Field>
                <Field label="Unused allowance at month end">
                  <select aria-label="Carry over" value={form.allowanceCarryOver ? 'CARRY' : 'LAPSE'} onChange={(e) => setForm({ ...form, allowanceCarryOver: e.target.value === 'CARRY' })}>
                    <option value="LAPSE">Ends with the month</option>
                    <option value="CARRY">Moves to next month</option>
                  </select>
                </Field>
              </FieldRow>
            )}
            <FieldRow>
              <Field label="Starts (optional)">
                <input type="date" value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} />
              </Field>
              <Field label="Ends (optional)">
                <input type="date" value={form.endsOn} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="Bill the company for">
                <select aria-label="Billing basis" value={form.billingBasis} onChange={(e) => setForm({ ...form, billingBasis: e.target.value as Agreement['billingBasis'] })}>
                  <option value="REDEEMED_AMOUNT">What employees actually used</option>
                  <option value="FACE_VALUE">The full value of each voucher used</option>
                </select>
              </Field>
              <Field label="Days to pay a statement">
                <input inputMode="numeric" value={form.paymentTermsDays} onChange={(e) => setForm({ ...form, paymentTermsDays: e.target.value.replace(/\D/g, '') })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="Value left when vouchers expire">
                <select aria-label="Unused value" value={form.unusedValuePolicy} onChange={(e) => setForm({ ...form, unusedValuePolicy: e.target.value as Agreement['unusedValuePolicy'] })}>
                  {(Object.keys(UNUSED_TEXT) as Agreement['unusedValuePolicy'][]).map((k) => (
                    <option key={k} value={k}>
                      {UNUSED_TEXT[k]}
                    </option>
                  ))}
                </select>
              </Field>
              {form.model !== 'PREPAID' && (
                <Field label="Credit limit (optional)" hint="Empty: the company's own limit.">
                  <input inputMode="decimal" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} />
                </Field>
              )}
            </FieldRow>
            <Notice tone="warning">How prepaid money, expired value and tax are booked is your accountant&apos;s decision. DineFlow keeps the figures apart so they can be booked correctly; it does not decide the tax treatment.</Notice>
          </>
        )}
      </Drawer>

      <Drawer
        open={person !== null}
        title={person?.id ? 'Edit employee' : 'Add employee'}
        onClose={() => setPerson(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setPerson(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!person || !person.employeeRef.trim() || !person.name.trim()} onClick={() => void savePerson()}>
              Save
            </button>
          </>
        }
      >
        {person && (
          <>
            <FieldRow>
              <Field label="Employee number">
                <input value={person.employeeRef} onChange={(e) => setPerson({ ...person, employeeRef: e.target.value })} />
              </Field>
              <Field label="Name">
                <input value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} />
              </Field>
            </FieldRow>
            <FieldRow>
              <Field label="Phone (optional)">
                <input value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} />
              </Field>
              <Field label="Email (optional)">
                <input value={person.email} onChange={(e) => setPerson({ ...person, email: e.target.value })} />
              </Field>
            </FieldRow>
          </>
        )}
      </Drawer>

      <Drawer
        open={importing !== null}
        title="Import employees"
        description="Choose a CSV file (or paste it). Columns: employee number, name, phone, email. A header row is skipped. Existing numbers are updated."
        onClose={() => setImporting(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setImporting(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!importing?.trim()} onClick={() => void doImport()}>
              Import
            </button>
          </>
        }
      >
        <Field label="CSV file">
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void f.text().then(setImporting);
            }}
          />
        </Field>
        <Field label="Or paste">
          <textarea rows={8} className="mono" value={importing ?? ''} onChange={(e) => setImporting(e.target.value)} placeholder={'E001,Nimal Perera,0771234567,nimal@example.com'} />
        </Field>
      </Drawer>
    </div>
  );
}
