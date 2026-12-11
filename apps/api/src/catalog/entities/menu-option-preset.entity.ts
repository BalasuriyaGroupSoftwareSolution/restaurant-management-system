import { Column, Entity, Index } from 'typeorm';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/** Which list a preset belongs to: the first option row (Type) or the second (Portion). */
export const OptionPresetKind = { TYPE: 'TYPE', PORTION: 'PORTION' } as const;
export type OptionPresetKind = (typeof OptionPresetKind)[keyof typeof OptionPresetKind];

/**
 * The restaurant's standard list of types (Chicken, Egg, ...) and portions
 * (Normal, Full, ...) to pick from when setting up an item. Only a list of
 * names: an item keeps its own values, so renaming or deleting a preset
 * never changes an item that is already on the menu.
 */
@Entity('menu_option_preset')
@Index('UQ_MENU_OPTION_PRESET_NAME', ['tenantId', 'kind', 'name'], { unique: true })
export class MenuOptionPresetEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 10 })
  kind!: OptionPresetKind;

  @Column({ type: 'varchar', length: 30 })
  name!: string;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;
}
