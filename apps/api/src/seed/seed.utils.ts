import { EnvironmentType, SeedOptions } from './seed-options.interface.js';

/**
 * Extracts seed configuration options from command-line arguments.
 * Supports flags for user counts and environment settings.
 * @param args - Raw command-line arguments (process.argv).
 */
export function extractOptions(args: string[]): SeedOptions {
  const options: SeedOptions = {
    adminEmail: '',
    adminPassword: '',
    userCount: 2,
    includeSampleUsers: false,
    environment: 'dev',
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const val = args[i + 1];

    if (arg === '--adminEmail' && val) options.adminEmail = val;
    else if (arg === '--adminPassword' && val) options.adminPassword = val;
    else if (arg === '--userCount' && val)
      options.userCount = parseInt(val, 10);
    else if (arg === '--includeSampleUsers' && val)
      options.includeSampleUsers = val === 'true';
    else if (arg === '--environment' && val)
      options.environment = val as EnvironmentType;
  }

  if (
    process.env.NODE_ENV === 'production' ||
    (options.environment as string) === 'production'
  ) {
    throw new Error('Database seeding cannot run in production environment.');
  }
  if (options.environment !== 'dev' && options.environment !== 'staging') {
    throw new Error('Invalid seeding environment. Use dev or staging.');
  }

  if (!options.adminEmail) {
    options.adminEmail = buildEmail(options.environment, 'admin');
  }

  if (!options.adminPassword) {
    options.adminPassword = buildPassword(options.environment, 'admin');
  }

  return options;
}

export function buildEmail(env: EnvironmentType, emailId: string): string {
  if (env === 'dev') {
    return `dineflow.${emailId}@gmail.com`;
  }
  if (env === 'staging') {
    return `dineflow.staging.${emailId}@gmail.com`;
  }

  throw new Error('Invalid environment');
}

export function buildPassword(
  env: EnvironmentType,
  passwordId: string,
): string {
  if (env === 'dev') {
    return `${passwordId}@Template.123`;
  }
  if (env === 'staging') {
    return `${passwordId}@Template.123`;
  }

  throw new Error('Invalid environment');
}
