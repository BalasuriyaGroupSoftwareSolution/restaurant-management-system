import { CreateDateColumn, PrimaryColumn, UpdateDateColumn, BeforeInsert } from 'typeorm';
import { generateShortId } from './utils/id-generator.util.js';

export const ID_LENGTH = 12;

export abstract class BaseEntity {
  @PrimaryColumn({ type: 'varchar', length: ID_LENGTH })
  id!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @BeforeInsert()
  generateId() {
    if (!this.id) {
      this.id = generateShortId();
    }
  }
}
