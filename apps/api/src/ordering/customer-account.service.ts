import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource, IsNull, MoreThan } from 'typeorm';
import { CustomerStatus, FeatureKey, TenantStatus } from '@dineflow/shared-types';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { EmailService } from '../email/email.service.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { nextCustomerSeq, normalisePhoneOrThrow } from '../customers/customer-records.js';
import { CustomerLoginCodeEntity, CustomerSessionEntity, IncomingOrderEntity } from './ordering.entities.js';
const PREFIX = { ONLINE: 'O', KIOSK: 'K', WAITER: 'W' } as const;

const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_MINUTES = 10;
const CODE_TRIES = 5;
/** Codes one address may ask for in an hour. */
const CODES_PER_HOUR = 5;
const SESSION_DAYS = 30;

/**
 * Customer accounts for the online store: no password. The customer types
 * their email, gets a six-digit code, and stays signed in on that browser
 * for 30 days. An account is the restaurant's customer record with that
 * email; a new customer gives a name and phone number the first time.
 * A phone number already saved for someone else is never taken over.
 */
@Injectable()
export class CustomerAccountService {
  private readonly logger = new Logger(CustomerAccountService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly entitlements: EntitlementsService,
    private readonly moduleRef: ModuleRef,
  ) {}

  private email(): EmailService | null {
    try {
      return this.moduleRef.get(EmailService, { strict: false });
    } catch {
      return null;
    }
  }

  private async tenant(slug: string) {
    const t = await this.dataSource.getRepository(TenantEntity).findOne({ where: { slug } });
    if (!t || t.status === TenantStatus.SUSPENDED || !(await this.entitlements.has(t.id, FeatureKey.ONLINE_ORDERING))) throw new NotFoundException('Online ordering is not open for this restaurant');
    return t;
  }

  /** Emails a sign-in code. Says the same whether or not the address is known. */
  async requestCode(slug: string, emailIn: string) {
    const t = await this.tenant(slug);
    const email = emailIn.trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) throw new BadRequestException('Give a valid email address');
    const mailer = this.email();
    if (!mailer) throw new ConflictException('Sign-in by email is not available here yet. You can still order without an account.');
    const recent = await this.dataSource.getRepository(CustomerLoginCodeEntity).countBy({ tenantId: t.id, email, createdAt: MoreThan(new Date(Date.now() - 3600_000)) });
    if (recent >= CODES_PER_HOUR) throw new HttpException('Too many codes asked for. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.dataSource.getRepository(CustomerLoginCodeEntity).save(this.dataSource.getRepository(CustomerLoginCodeEntity).create({ tenantId: t.id, email, codeHash: hash(`${t.id}:${email}:${code}`), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000), tries: 0, usedAt: null }));
    await mailer.send({
      recipients: [email],
      subject: `${code} is your ${t.name} sign-in code`,
      text: `Your code to sign in and order from ${t.name} is ${code}. It works for ${CODE_MINUTES} minutes.\n\nIf you did not ask for it, you can ignore this email.`,
      html: `<p style="font-family:Arial,sans-serif;font-size:15px">Your code to sign in and order from ${t.name.replace(/[<>&"]/g, '')} is</p><p style="font-family:Arial,sans-serif;font-size:28px;letter-spacing:4px"><strong>${code}</strong></p><p style="font-family:Arial,sans-serif;font-size:13px;color:#666">It works for ${CODE_MINUTES} minutes. If you did not ask for it, you can ignore this email.</p>`,
    });
    return { sent: true, minutes: CODE_MINUTES };
  }

  /** Checks the code and signs in; a first-time customer also gives a name and phone number. */
  async verify(slug: string, input: { email: string; code: string; name?: string | null; phone?: string | null; marketingConsent?: boolean }) {
    const t = await this.tenant(slug);
    const email = input.email.trim().toLowerCase();
    const repo = this.dataSource.getRepository(CustomerLoginCodeEntity);
    const row = await repo.findOne({ where: { tenantId: t.id, email, usedAt: IsNull(), expiresAt: MoreThan(new Date()) }, order: { createdAt: 'DESC' } });
    if (!row || row.tries >= CODE_TRIES) throw new UnauthorizedException('The code has run out. Ask for a new one.');
    const given = Buffer.from(hash(`${t.id}:${email}:${(input.code ?? '').trim()}`));
    if (!timingSafeEqual(given, Buffer.from(row.codeHash))) {
      await repo.update({ id: row.id }, { tries: row.tries + 1 });
      throw new UnauthorizedException(row.tries + 1 >= CODE_TRIES ? 'Too many wrong codes. Ask for a new one.' : 'Wrong code');
    }
    const customer = await this.dataSource.transaction(async (m) => {
      let c = await m.findOne(CustomerEntity, { where: { tenantId: t.id, email, erasedAt: IsNull() }, order: { createdAt: 'ASC' } });
      if (!c) {
        const name = input.name?.trim();
        if (!name || !input.phone) throw new HttpException({ statusCode: 428, code: 'NEW_CUSTOMER', message: 'Welcome! Give your name and phone number to finish.' }, 428);
        let phoneNormalized: string;
        try {
          phoneNormalized = normalisePhoneOrThrow(input.phone, t.countryCode);
        } catch {
          throw new BadRequestException('Give a phone number the restaurant can call');
        }
        if (await m.exists(CustomerEntity, { where: { tenantId: t.id, phoneNormalized } })) throw new ConflictException('This phone number is already saved with the restaurant. Ask them to add your email to it, then sign in again.');
        c = await m.save(
          m.create(CustomerEntity, {
            tenantId: t.id,
            seq: await nextCustomerSeq(m, t.id),
            name: name.slice(0, 120),
            phone: input.phone.trim().slice(0, 30),
            phoneNormalized,
            email,
            status: CustomerStatus.Active,
            source: 'ONLINE',
            marketingConsent: !!input.marketingConsent,
            consentChangedAt: input.marketingConsent ? new Date() : null,
            consentChangedBy: null,
          }),
        );
      }
      if (c.status !== CustomerStatus.Active) throw new ConflictException('This account cannot be used online. Please contact the restaurant.');
      await m.update(CustomerLoginCodeEntity, { id: row.id }, { usedAt: new Date() });
      return c;
    });
    const token = randomBytes(32).toString('base64url');
    await this.dataSource.getRepository(CustomerSessionEntity).save(this.dataSource.getRepository(CustomerSessionEntity).create({ tenantId: t.id, customerId: customer.id, tokenHash: hash(token), expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000), revokedAt: null }));
    return { token, ...(await this.profile(t, customer)) };
  }

  /** The signed-in customer, or null when there is no (valid) token. */
  async session(slug: string, token: string | undefined, required = true) {
    if (!token) {
      if (required) throw new UnauthorizedException('Sign in again');
      return null;
    }
    const t = await this.tenant(slug);
    const s = await this.dataSource.getRepository(CustomerSessionEntity).findOne({ where: { tenantId: t.id, tokenHash: hash(token), revokedAt: IsNull(), expiresAt: MoreThan(new Date()) } });
    const c = s ? await this.dataSource.getRepository(CustomerEntity).findOne({ where: { tenantId: t.id, id: s.customerId, erasedAt: IsNull() } }) : null;
    if (!s || !c || c.status !== CustomerStatus.Active) throw new UnauthorizedException('Sign in again');
    return { tenant: t, customer: c, session: s };
  }

  private async profile(t: TenantEntity, c: CustomerEntity) {
    const [acct] = (await this.dataSource.query(`SELECT points FROM loyalty_account WHERE "tenantId" = $1 AND "customerId" = $2`, [t.id, c.id])) as { points: number }[];
    const [prog] = (await this.dataSource.query(`SELECT enabled, "pointValueMinor", "minRedeemPoints", "maxRedeemBp" FROM loyalty_program WHERE "tenantId" = $1`, [t.id])) as { enabled: boolean; pointValueMinor: number; minRedeemPoints: number; maxRedeemBp: number }[];
    const loyalty = prog?.enabled && (await this.entitlements.has(t.id, FeatureKey.LOYALTY_BASIC)) ? { points: Number(acct?.points ?? 0), pointValueMinor: Number(prog.pointValueMinor), minRedeemPoints: Number(prog.minRedeemPoints), maxRedeemBp: Number(prog.maxRedeemBp) } : null;
    return { customer: { name: c.name, phone: c.phone, email: c.email, marketingConsent: c.marketingConsent }, loyalty };
  }

  async me(slug: string, token: string | undefined) {
    const { tenant, customer } = (await this.session(slug, token))!;
    const orders = await this.dataSource.getRepository(IncomingOrderEntity).find({ where: { tenantId: tenant.id, customerId: customer.id }, order: { placedAt: 'DESC' }, take: 10 });
    return {
      ...(await this.profile(tenant, customer)),
      orders: orders.map((o) => ({ number: `${PREFIX[o.source]}-${o.number}`, placedAt: o.placedAt.toISOString(), scheduledFor: o.scheduledFor?.toISOString() ?? null, channel: o.channel, totalMinor: o.totalMinor, status: o.status, lines: o.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, modifierIds: l.modifierIds, quantity: l.quantity, name: l.name, variantName: l.variantName })) })),
    };
  }

  /** Name and offers agreement; the phone number is changed by the restaurant. */
  async update(slug: string, token: string | undefined, input: { name?: string; marketingConsent?: boolean }) {
    const { tenant, customer } = (await this.session(slug, token))!;
    if (input.name !== undefined) {
      if (!input.name.trim()) throw new BadRequestException('Give your name');
      customer.name = input.name.trim().slice(0, 120);
    }
    if (input.marketingConsent !== undefined && input.marketingConsent !== customer.marketingConsent) {
      customer.marketingConsent = input.marketingConsent;
      customer.consentChangedAt = new Date();
      customer.consentChangedBy = null;
    }
    await this.dataSource.getRepository(CustomerEntity).save(customer);
    return this.profile(tenant, customer);
  }

  async signOut(slug: string, token: string | undefined) {
    const s = await this.session(slug, token, false).catch(() => null);
    if (s) await this.dataSource.getRepository(CustomerSessionEntity).update({ id: s.session.id }, { revokedAt: new Date() });
    return { ok: true };
  }
}
