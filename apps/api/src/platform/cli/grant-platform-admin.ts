/**
 * Makes an existing DineFlow user a Balasuriya Group platform admin.
 * Use it once for the first SUPER admin; after that, add others in
 * Platform > Admins on the website.
 *
 *   pnpm --filter @dineflow/api platform:admin you@balasuriya.lk SUPER
 *
 * The person must have signed up on the website first. Reads the database
 * settings from apps/api/.env, like the migration commands.
 */
import 'reflect-metadata';
import dataSource from '../../database/data-source.js';
import { PlatformRole } from '@dineflow/shared-types';
import { UserEntity } from '../../user-domain/user/entities/user.entity.js';
import { PlatformAdminEntity } from '../entities/platform-admin.entity.js';

async function main(): Promise<number> {
  const [email, roleArg = PlatformRole.SUPER] = process.argv.slice(2).filter((a) => a !== '--');
  const role = roleArg.toUpperCase() as PlatformRole;
  if (!email || !Object.values(PlatformRole).includes(role)) {
    console.error('Usage: pnpm --filter @dineflow/api platform:admin <email> [SUPER|SUPPORT]');
    return 1;
  }
  await dataSource.initialize();
  try {
    const user = await dataSource
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .where('lower(u.email) = lower(:email)', { email })
      .getOne();
    if (!user) {
      console.error(`No DineFlow account uses ${email}. Sign up on the website first, then run this again.`);
      return 1;
    }
    const admins = dataSource.getRepository(PlatformAdminEntity);
    const existing = await admins.findOne({ where: { userId: user.id } });
    if (existing) {
      existing.role = role;
      existing.active = true;
      await admins.save(existing);
    } else {
      await admins.save(admins.create({ userId: user.id, role, active: true, createdBy: null }));
    }
    console.log(`${user.email} is now a ${role} platform admin. Reload the website to see the Platform menu.`);
    return 0;
  } finally {
    await dataSource.destroy();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
