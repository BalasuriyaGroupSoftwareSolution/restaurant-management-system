import { useState } from 'react';
import { dfApi } from '../../../API/dineflowApi';
import { Drawer, ErrorBanner, Field, FieldRow } from '../UI/ui';
import { CHANNELS, type Customer } from './customers.types';

interface Form {
  name: string;
  phone: string;
  altPhone: string;
  email: string;
  dateOfBirth: string;
  address: string;
  notes: string;
  marketingConsent: boolean;
  preferredChannel: string;
}

const fromCustomer = (c: Customer | null): Form => ({
  name: c?.name ?? '',
  phone: c?.phone ?? '',
  altPhone: c?.altPhone ?? '',
  email: c?.email ?? '',
  dateOfBirth: c?.dateOfBirth ?? '',
  address: c?.address ?? '',
  notes: c?.notes ?? '',
  marketingConsent: c?.marketingConsent ?? false,
  preferredChannel: c?.preferredChannel ?? '',
});

/**
 * Add or edit a customer. The mobile number is the key: the API refuses a
 * number that is already saved (written any way), and says for whom.
 */
export function CustomerForm({ tenantId, customer, open, onClose, onSaved }: { tenantId: string | null; customer: Customer | null; open: boolean; onClose: () => void; onSaved: (c: Customer) => void }) {
  const [form, setForm] = useState<Form>(() => fromCustomer(customer));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  const save = async () => {
    setSaving(true);
    try {
      const body = {
        name: form.name.trim(),
        phone: form.phone.trim(),
        altPhone: form.altPhone.trim() || null,
        email: form.email.trim() || null,
        dateOfBirth: form.dateOfBirth || null,
        address: form.address.trim() || null,
        notes: form.notes.trim() || null,
        marketingConsent: form.marketingConsent,
        preferredChannel: form.preferredChannel || null,
      };
      const saved = customer ? await dfApi<Customer>('patch', `/customers/${customer.id}`, tenantId, body) : await dfApi<Customer>('post', '/customers', tenantId, body);
      setError(null);
      onSaved(saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={open}
      title={customer ? `Edit ${customer.name}` : 'Add customer'}
      description={customer ? `Customer ${customer.code}` : 'The mobile number finds the customer on the till.'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={saving || !form.name.trim() || !form.phone.trim()} onClick={() => void save()}>
            {customer ? 'Save changes' : 'Add customer'}
          </button>
        </>
      }
    >
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Field label="Full name">
        <input value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="Saman Perera" />
      </Field>
      <FieldRow>
        <Field label="Mobile number" hint="077 123 4567 or +94 77 123 4567">
          <input value={form.phone} maxLength={30} inputMode="tel" onChange={(e) => set({ phone: e.target.value })} />
        </Field>
        <Field label="Other phone (optional)">
          <input value={form.altPhone} maxLength={30} inputMode="tel" onChange={(e) => set({ altPhone: e.target.value })} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="E-mail (optional)">
          <input value={form.email} maxLength={254} type="email" onChange={(e) => set({ email: e.target.value })} />
        </Field>
        <Field label="Date of birth (optional)" hint="For birthday offers.">
          <input value={form.dateOfBirth} type="date" onChange={(e) => set({ dateOfBirth: e.target.value })} />
        </Field>
      </FieldRow>
      <Field label="Address (optional)" hint="Also used for deliveries.">
        <textarea value={form.address} maxLength={400} rows={2} onChange={(e) => set({ address: e.target.value })} />
      </Field>
      <Field label="Notes (optional)" hint="For staff, e.g. allergies or favourite table. Do not write card or ID numbers here.">
        <textarea value={form.notes} maxLength={1000} rows={3} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
      <Field label="Contact by">
        <select value={form.preferredChannel} onChange={(e) => set({ preferredChannel: e.target.value })}>
          {CHANNELS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <label className="cust-consent">
        <input type="checkbox" checked={form.marketingConsent} onChange={(e) => set({ marketingConsent: e.target.checked })} />
        <span>
          <strong>The customer agrees to receive offers.</strong> Only tick this if the customer said yes. Offers are never sent to customers without it.
        </span>
      </label>
    </Drawer>
  );
}
