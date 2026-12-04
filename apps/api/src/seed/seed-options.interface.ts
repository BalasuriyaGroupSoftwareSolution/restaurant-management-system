/**
 * Configuration options for the database seeding process in Odysseus.
 */
export interface SeedOptions {
  adminEmail: string;
  adminPassword: string;
  userCount: number;
  includeSampleUsers?: boolean;
  environment: EnvironmentType;
}

export type EnvironmentType = 'dev' | 'staging';
