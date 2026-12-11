import { dfApi } from '../../../API/dineflowApi';

export type PresetKind = 'TYPE' | 'PORTION';

export interface OptionPreset {
  id: string;
  kind: PresetKind;
  name: string;
  sortOrder: number;
}

/** The restaurant's standard types and portions. A new restaurant gets the standard list. */
export const listPresets = (tenantId: string | null) => dfApi<OptionPreset[]>('get', '/menu/option-presets', tenantId);
export const addPreset = (tenantId: string | null, kind: PresetKind, name: string) => dfApi<OptionPreset>('post', '/menu/option-presets', tenantId, { kind, name });
export const updatePreset = (tenantId: string | null, id: string, body: { name?: string; sortOrder?: number }) =>
  dfApi<OptionPreset>('patch', `/menu/option-presets/${id}`, tenantId, body);
export const deletePreset = (tenantId: string | null, id: string) => dfApi('delete', `/menu/option-presets/${id}`, tenantId);

/** A row named like "Portion" or "Size" picks from the portion list; any other row from the types. */
export const kindForRow = (rowName: string): PresetKind => (/portion|size/i.test(rowName) ? 'PORTION' : 'TYPE');

export const namesOf = (presets: OptionPreset[], kind: PresetKind) => presets.filter((p) => p.kind === kind).map((p) => p.name);

/** Picked values in the list's order, then any others in the order they were added. */
export function orderPicked(listNames: string[], picked: string[]): string[] {
  const at = (v: string) => listNames.findIndex((n) => n.toLowerCase() === v.toLowerCase());
  const inList = picked.filter((v) => at(v) >= 0).sort((a, b) => at(a) - at(b));
  return [...inList, ...picked.filter((v) => at(v) < 0)];
}
