import { useState } from 'react';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Drawer, Field } from '../UI/ui';
import { orderPicked, type OptionPreset, type PresetKind } from './menu-presets-api';

/**
 * Pick values from the restaurant's list as chips (Normal, Full, ...), or
 * type one that is not on the list. The picked values come back in the
 * list's order, so the till shows them in the same order every time.
 */
export function ChoiceChips({
  label,
  listNames,
  picked,
  onChange,
  placeholder,
}: {
  label: string;
  listNames: string[];
  picked: string[];
  onChange: (picked: string[]) => void;
  placeholder?: string;
}) {
  const [other, setOther] = useState('');
  const isPicked = (v: string) => picked.some((p) => p.toLowerCase() === v.toLowerCase());
  const toggle = (v: string) => onChange(isPicked(v) ? picked.filter((p) => p.toLowerCase() !== v.toLowerCase()) : orderPicked(listNames, [...picked, v]));
  const extra = picked.filter((p) => !listNames.some((n) => n.toLowerCase() === p.toLowerCase()));
  const addOther = () => {
    const v = other.trim().replace(/\s+/g, ' ').replace(/,/g, '');
    if (v && !isPicked(v)) onChange(orderPicked(listNames, [...picked, v]));
    setOther('');
  };
  return (
    <div className="menu-chips" role="group" aria-label={label}>
      {[...listNames, ...extra].map((v) => (
        <button key={v} type="button" className={`menu-chip${isPicked(v) ? ' is-on' : ''}`} aria-pressed={isPicked(v)} onClick={() => toggle(v)}>
          {isPicked(v) && <Check size={14} />}
          {v}
        </button>
      ))}
      <span className="menu-chip-other">
        <input
          value={other}
          maxLength={40}
          placeholder={placeholder ?? 'Other…'}
          aria-label={`Another ${label.toLowerCase()}`}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addOther();
            }
          }}
        />
        <button type="button" className="btn btn-outline btn-sm" disabled={!other.trim()} onClick={addOther} aria-label="Add">
          <Plus size={14} />
        </button>
      </span>
    </div>
  );
}

const TITLES: Record<PresetKind, { title: string; example: string }> = {
  PORTION: { title: 'Portions', example: 'e.g. 4 portions' },
  TYPE: { title: 'Types', example: 'e.g. Seafood' },
};

/**
 * The restaurant's standard lists of portions and types: add, rename,
 * reorder and delete. Items already on the menu keep their own names, so a
 * change here only affects what is offered when setting up an item.
 */
export function PresetsDrawer({
  open,
  presets,
  onClose,
  onAdd,
  onRename,
  onMove,
  onDelete,
}: {
  open: boolean;
  presets: OptionPreset[];
  onClose: () => void;
  onAdd: (kind: PresetKind, name: string) => Promise<boolean>;
  onRename: (preset: OptionPreset, name: string) => Promise<boolean>;
  onMove: (preset: OptionPreset, swapWith: OptionPreset) => Promise<boolean>;
  onDelete: (preset: OptionPreset) => Promise<boolean>;
}) {
  return (
    <Drawer
      open={open}
      title="Portions & types list"
      description="The choices offered when you add an item or set its types and portions. Items already on the menu keep their names."
      onClose={onClose}
    >
      {(['PORTION', 'TYPE'] as const).map((kind) => (
        <PresetList key={kind} kind={kind} rows={presets.filter((p) => p.kind === kind)} onAdd={onAdd} onRename={onRename} onMove={onMove} onDelete={onDelete} />
      ))}
    </Drawer>
  );
}

function PresetList({
  kind,
  rows,
  onAdd,
  onRename,
  onMove,
  onDelete,
}: {
  kind: PresetKind;
  rows: OptionPreset[];
  onAdd: (kind: PresetKind, name: string) => Promise<boolean>;
  onRename: (preset: OptionPreset, name: string) => Promise<boolean>;
  onMove: (preset: OptionPreset, swapWith: OptionPreset) => Promise<boolean>;
  onDelete: (preset: OptionPreset) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const { title, example } = TITLES[kind];
  const add = async () => {
    if (name.trim() && (await onAdd(kind, name.trim()))) setName('');
  };
  const rename = async (p: OptionPreset) => {
    if (editText.trim() && editText.trim() !== p.name && !(await onRename(p, editText.trim()))) return;
    setEditing(null);
  };
  return (
    <section className="menu-preset-list" aria-label={title}>
      <h3>{title}</h3>
      <form
        className="menu-inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Field label={`New ${kind === 'PORTION' ? 'portion' : 'type'}`}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={example} maxLength={30} />
        </Field>
        <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
          Add
        </button>
      </form>
      <ul className="menu-category-list">
        {rows.map((p, i) => (
          <li key={p.id}>
            {editing === p.id ? (
              <form
                className="menu-preset-edit"
                onSubmit={(e) => {
                  e.preventDefault();
                  void rename(p);
                }}
              >
                <input value={editText} onChange={(e) => setEditText(e.target.value)} maxLength={30} autoFocus aria-label={`New name for ${p.name}`} />
                <button type="submit" className="btn btn-primary btn-sm" aria-label="Save name">
                  <Check size={14} />
                </button>
                <button type="button" className="btn btn-outline btn-sm" aria-label="Cancel" onClick={() => setEditing(null)}>
                  <X size={14} />
                </button>
              </form>
            ) : (
              <>
                <span className="strong">{p.name}</span>
                <span className="menu-preset-actions">
                  <button type="button" className="menu-icon-btn" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => void onMove(p, rows[i - 1]!)}>
                    <ArrowUp size={15} />
                  </button>
                  <button type="button" className="menu-icon-btn" aria-label={`Move ${p.name} down`} disabled={i === rows.length - 1} onClick={() => void onMove(p, rows[i + 1]!)}>
                    <ArrowDown size={15} />
                  </button>
                  <button
                    type="button"
                    className="menu-icon-btn"
                    aria-label={`Rename ${p.name}`}
                    onClick={() => {
                      setEditing(p.id);
                      setEditText(p.name);
                    }}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="menu-icon-btn is-danger"
                    aria-label={`Delete ${p.name}`}
                    onClick={() => {
                      if (window.confirm(`Delete ${p.name} from the list? Items that use it keep it.`)) void onDelete(p);
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
