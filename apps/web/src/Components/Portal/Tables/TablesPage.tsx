import { useCallback, useEffect, useState } from 'react';
import { LayoutGrid, Plus, Trash2 } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { EmptyState, ErrorBanner, Field, FieldRow, PageHeader, Panel, Tabs } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';
import './TablesPage.scss';

type Shape = 'SQUARE' | 'ROUND' | 'LONG';
interface Table {
  id: string;
  label: string;
  seats: number;
  shape: Shape;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Plan {
  id: string;
  name: string;
  width: number;
  height: number;
  sortOrder: number;
  tables: Table[];
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The selected table's details. Keyed by the saved table, so it starts again after each save. */
function TableForm({
  table,
  others,
  moving,
  onMove,
  onSave,
  onRemove,
}: {
  table: Table;
  others: Plan[];
  moving: boolean;
  onMove: () => void;
  onSave: (body: Partial<Table> & { floorPlanId?: string }) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState(table);
  const num = (v: string) => Number(v.replace(/\D/g, '')) || 1;
  return (
    <Panel title={`Table ${table.label}`}>
      <FieldRow>
        <Field label="Name" hint="Printed on bills, e.g. 4 or T12.">
          <input aria-label="Table name" maxLength={20} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
        </Field>
        <Field label="Seats">
          <input aria-label="Seats" inputMode="numeric" value={draft.seats} onChange={(e) => setDraft({ ...draft, seats: num(e.target.value) })} />
        </Field>
      </FieldRow>
      <Field label="Shape">
        <select aria-label="Shape" value={draft.shape} onChange={(e) => setDraft({ ...draft, shape: e.target.value as Shape })}>
          <option value="SQUARE">Square</option>
          <option value="ROUND">Round</option>
          <option value="LONG">Long</option>
        </select>
      </Field>
      <FieldRow>
        <Field label="Width (squares)">
          <input aria-label="Width" inputMode="numeric" value={draft.w} onChange={(e) => setDraft({ ...draft, w: num(e.target.value) })} />
        </Field>
        <Field label="Depth (squares)">
          <input aria-label="Depth" inputMode="numeric" value={draft.h} onChange={(e) => setDraft({ ...draft, h: num(e.target.value) })} />
        </Field>
      </FieldRow>
      <div className="tables-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onSave({ label: draft.label, seats: draft.seats, shape: draft.shape, w: draft.w, h: draft.h })}>
          Save table
        </button>
        <button type="button" className={`btn btn-sm ${moving ? 'btn-primary' : 'btn-outline'}`} onClick={onMove}>
          {moving ? 'Tap a square…' : 'Move'}
        </button>
        {others.length > 0 && (
          <select aria-label="Move to area" className="btn btn-outline btn-sm" value="" onChange={(e) => e.target.value && onSave({ label: table.label, floorPlanId: e.target.value, x: 0, y: 0 })}>
            <option value="">Move to area…</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="btn btn-outline btn-sm" aria-label="Remove table" onClick={onRemove}>
          <Trash2 size={14} />
        </button>
      </div>
    </Panel>
  );
}

/** The area's name and size. */
function AreaForm({ plan, onSave, onRemove }: { plan: Plan; onSave: (body: { name: string; width: number; height: number }) => void; onRemove: () => void }) {
  const [area, setArea] = useState({ name: plan.name, width: String(plan.width), height: String(plan.height) });
  return (
    <Panel title="Area">
      <Field label="Name">
        <input aria-label="Area name" maxLength={60} value={area.name} onChange={(e) => setArea({ ...area, name: e.target.value })} />
      </Field>
      <FieldRow>
        <Field label="Width (squares)">
          <input aria-label="Plan width" inputMode="numeric" value={area.width} onChange={(e) => setArea({ ...area, width: e.target.value.replace(/\D/g, '') })} />
        </Field>
        <Field label="Depth (squares)">
          <input aria-label="Plan depth" inputMode="numeric" value={area.height} onChange={(e) => setArea({ ...area, height: e.target.value.replace(/\D/g, '') })} />
        </Field>
      </FieldRow>
      <div className="tables-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onSave({ name: area.name, width: Number(area.width), height: Number(area.height) })}>
          Save area
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={onRemove}>
          Remove area
        </button>
      </div>
    </Panel>
  );
}

/** The grid editor for one area: tap an empty cell to add a table, tap a table to edit it, then tap a cell to move it there. */
function PlanEditor({ tenantId, plan, plans, onChanged, onError }: { tenantId: string; plan: Plan; plans: Plan[]; onChanged: () => void; onError: (e: string) => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const chosen = plan.tables.find((x) => x.id === selected) ?? null;

  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
      onChanged();
    } catch (e) {
      onError(message(e));
    }
  };
  const nextLabel = () => {
    const used = new Set(plans.flatMap((p) => p.tables.map((t) => t.label)));
    let n = 1;
    while (used.has(String(n))) n++;
    return String(n);
  };
  const cell = (x: number, y: number) => {
    if (moving && chosen) {
      setMoving(false);
      return void run(() => dfApi('patch', `/tables/${chosen.id}`, tenantId, { label: chosen.label, x, y }));
    }
    void run(async () => {
      const t = await dfApi<Table>('post', `/floor-plans/${plan.id}/tables`, tenantId, { label: nextLabel(), x, y });
      setSelected(t.id);
    });
  };

  const covered = new Set<string>();
  for (const t of plan.tables) for (let i = 0; i < t.w; i++) for (let j = 0; j < t.h; j++) covered.add(`${t.x + i},${t.y + j}`);
  const seats = plan.tables.reduce((s, t) => s + t.seats, 0);

  return (
    <div className="tables-editor">
      <Panel title={plan.name} description={`${plan.tables.length} tables, ${seats} seats. Tap an empty square to add a table; tap a table to change it.`} flush>
        <div className="tables-grid" style={{ gridTemplateColumns: `repeat(${plan.width}, 1fr)`, gridTemplateRows: `repeat(${plan.height}, 1fr)` }} data-testid="floor-grid">
          {Array.from({ length: plan.width * plan.height }, (_, i) => {
            const x = i % plan.width;
            const y = Math.floor(i / plan.width);
            if (covered.has(`${x},${y}`)) return null;
            return <button key={`c${x},${y}`} type="button" aria-label={`Empty square ${x + 1}, ${y + 1}`} className={`tables-cell${moving ? ' is-target' : ''}`} style={{ gridColumn: x + 1, gridRow: y + 1 }} onClick={() => cell(x, y)} />;
          })}
          {plan.tables.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`tables-table shape-${t.shape.toLowerCase()}${t.id === selected ? ' is-selected' : ''}`}
              style={{ gridColumn: `${t.x + 1} / span ${t.w}`, gridRow: `${t.y + 1} / span ${t.h}` }}
              onClick={() => {
                setMoving(false);
                setSelected(t.id);
              }}
            >
              <strong>{t.label}</strong>
              <span>{t.seats} seats</span>
            </button>
          ))}
        </div>
      </Panel>

      <div className="tables-side">
        {chosen ? (
          <TableForm
            key={JSON.stringify(chosen)}
            table={chosen}
            others={plans.filter((p) => p.id !== plan.id)}
            moving={moving}
            onMove={() => setMoving(!moving)}
            onSave={(body) => void run(() => dfApi('patch', `/tables/${chosen.id}`, tenantId, body))}
            onRemove={() =>
              window.confirm(`Remove table ${chosen.label}? Past orders keep the table name.`) &&
              void run(async () => {
                await dfApi('delete', `/tables/${chosen.id}`, tenantId);
                setSelected(null);
              })
            }
          />
        ) : (
          <AreaForm
            key={`${plan.id}${plan.name}${plan.width}x${plan.height}`}
            plan={plan}
            onSave={(body) => void run(() => dfApi('patch', `/floor-plans/${plan.id}`, tenantId, { ...body, sortOrder: plan.sortOrder }))}
            onRemove={() => window.confirm(`Remove ${plan.name} and its ${plan.tables.length} tables?`) && void run(() => dfApi('delete', `/floor-plans/${plan.id}`, tenantId))}
          />
        )}
      </div>
    </div>
  );
}

/** Phase 2, tables: floor plans per branch. Tills get them at their next check-in and show a Tables view. */
export const TablesPage = () => {
  const { tenantId, branchId, branches } = useTenantBranch();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [planId, setPlanId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: string) => setError(e), []);

  const load = useCallback(() => {
    if (!tenantId || !branchId) return;
    dfApi<Plan[]>('get', `/branches/${branchId}/floor-plans`, tenantId)
      .then((p) => {
        setPlans(p);
        setError(null);
      })
      .catch((e: unknown) => setError(message(e)));
  }, [tenantId, branchId]);
  useEffect(load, [load]);

  const addArea = async () => {
    const name = window.prompt('Name of the area, e.g. Inside, Terrace, Bar');
    if (!name?.trim() || !tenantId) return;
    try {
      const p = await dfApi<Plan>('post', `/branches/${branchId}/floor-plans`, tenantId, { name: name.trim(), sortOrder: plans?.length ?? 0 });
      setPlanId(p.id);
      load();
    } catch (e) {
      setError(message(e));
    }
  };

  const plan = plans?.find((p) => p.id === planId) ?? plans?.[0];
  const branchName = branches.find((b) => b.id === branchId)?.name ?? 'this branch';
  return (
    <div className="ui-page">
      <PageHeader
        title="Tables"
        description={`Floor plan for ${branchName}. Tills show it as a Tables view: free tables, taken tables with the bill so far, and a tap to start a dine-in order.`}
        actions={
          <button type="button" className="btn btn-primary" onClick={() => void addArea()}>
            <Plus size={16} />
            Add area
          </button>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <FeatureGate feature="tables.basic" name="Tables">
        {plans && plans.length === 0 && <EmptyState icon={LayoutGrid} title="No floor plan yet" text="Add an area (for example Inside), then tap squares to place tables." />}
        {plans && plan && tenantId && (
          <>
            {plans.length > 1 && <Tabs<string> items={plans.map((p) => ({ id: p.id, label: p.name, count: p.tables.length }))} value={plan.id} onChange={setPlanId} />}
            <PlanEditor tenantId={tenantId} plan={plan} plans={plans} onChanged={load} onError={onError} />
          </>
        )}
      </FeatureGate>
    </div>
  );
};
