import { describe, expect, it } from 'vitest';
import {
  CODE_ALPHABET,
  CODE_BODY_LENGTH,
  checkCharacter,
  checkVoucher,
  eligibleAmount,
  formatCode,
  generateCode,
  generateCodes,
  offlineDecision,
  parseCode,
  qrPayload,
  settleRedemptions,
  VOUCHER_CACHE_MAX_AGE_MS,
  type RedemptionContext,
  type VoucherRules,
} from './index.js';

const giftVoucher = (over: Partial<VoucherRules> = {}): VoucherRules => ({
  code: 'K7QM3XRT9PWA' + checkCharacter('K7QM3XRT9PWA'),
  kind: 'STORED_VALUE',
  status: 'ACTIVE',
  campaignActive: true,
  startsOn: null,
  expiresOn: '2027-03-31',
  branchIds: [],
  productIds: [],
  categoryIds: [],
  minBillMinor: 0,
  maxPerVisitMinor: null,
  partialUse: true,
  maxUses: null,
  usesCount: 0,
  balanceMinor: 150_000,
  customerId: null,
  lockedTerminalId: null,
  offlinePolicy: 'LIMITED',
  offlineLimitMinor: 200_000,
  ...over,
});

const NOW = Date.parse('2026-12-20T10:00:00Z');
const bill = (over: Partial<RedemptionContext> = {}): RedemptionContext => ({
  today: '2026-12-20',
  branchId: 'BR1',
  terminalId: 'T1',
  customerId: null,
  billTotalMinor: 350_000,
  dueMinor: 350_000,
  lines: [
    { productId: 'rice', categoryId: 'mains', amountMinor: 250_000 },
    { productId: 'cola', categoryId: 'drinks', amountMinor: 100_000 },
  ],
  online: true,
  ...over,
});
const offline = (over: Partial<RedemptionContext> = {}) => bill({ online: false, cachePulledAt: new Date(NOW - 60_000).toISOString(), nowMs: NOW, ...over });

describe('codes', () => {
  it('makes 12 random characters, a check character and an optional prefix', () => {
    const c = generateCode();
    expect(c).toHaveLength(CODE_BODY_LENGTH);
    expect([...c].every((ch) => CODE_ALPHABET.includes(ch))).toBe(true);
    expect(generateCode('ny27')).toMatch(/^NY27-[A-Z2-9]{13}$/);
  });

  it('never uses look-alike characters', () => {
    const many = generateCodes(500).join('');
    expect(many).not.toMatch(/[01OIL]/);
  });

  it('1,000 codes are all different and pass their own check', () => {
    const codes = generateCodes(1000, 'ABC');
    expect(new Set(codes).size).toBe(1000);
    expect(codes.every((c) => parseCode(c).ok)).toBe(true);
  });

  it('skips codes that already exist', () => {
    const first = generateCode();
    let calls = 0;
    const fixed = (b: Uint8Array) => {
      // Same bytes on the first two codes, then real randomness.
      if (calls++ < 2) b.fill(5);
      else globalThis.crypto.getRandomValues(b);
    };
    const codes = generateCodes(2, null, (c) => c === first, fixed);
    expect(codes).toHaveLength(2);
    expect(new Set(codes).size).toBe(2);
  });

  it('is not sequential: consecutive codes share no long common start', () => {
    const codes = generateCodes(200);
    const sameStart = codes.slice(1).filter((c, i) => c.slice(0, 6) === codes[i]!.slice(0, 6));
    expect(sameStart).toHaveLength(0);
  });

  it('reads typed, grouped, lower-case and QR forms the same', () => {
    const code = generateCode('NY27');
    const grouped = formatCode(code);
    expect(grouped).toMatch(/^NY27-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]$/);
    for (const input of [code, grouped, grouped.toLowerCase(), ` ${grouped.replace(/-/g, ' ')} `, qrPayload(code)]) {
      const p = parseCode(input);
      expect(p.ok && p.code).toBe(code);
    }
  });

  it('catches a wrong character and swapped neighbours before any lookup', () => {
    const code = generateCode();
    const wrong = (code[3] === 'A' ? 'B' : 'A');
    const typo = code.slice(0, 3) + wrong + code.slice(4);
    expect(parseCode(typo)).toMatchObject({ ok: false, reason: 'BAD_CHECK' });
    for (let i = 0; i < code.length - 2; i++) {
      if (code[i] === code[i + 1]) continue;
      const swapped = code.slice(0, i) + code[i + 1] + code[i] + code.slice(i + 2);
      expect(parseCode(swapped).ok).toBe(false);
    }
  });

  it('explains empty, short and foreign input', () => {
    expect(parseCode('  ')).toMatchObject({ ok: false, reason: 'EMPTY' });
    expect(parseCode('ABC')).toMatchObject({ ok: false, reason: 'TOO_SHORT' });
    expect(parseCode('0000000000000')).toMatchObject({ ok: false, reason: 'BAD_CHARACTER' });
  });
});

describe('checkVoucher: stored value', () => {
  it('bill 3,500, voucher 1,500: takes 1,500, customer pays 2,000', () => {
    const r = checkVoucher(giftVoucher(), bill());
    expect(r).toMatchObject({ ok: true, applyMinor: 150_000, balanceAfterMinor: 0, forfeitMinor: 0, mode: 'ONLINE' });
  });

  it('partial use keeps what is left on the voucher', () => {
    const r = checkVoucher(giftVoucher({ balanceMinor: 500_000 }), bill());
    expect(r).toMatchObject({ ok: true, applyMinor: 350_000, balanceAfterMinor: 150_000, forfeitMinor: 0 });
  });

  it('full redemption: the rest is lost and the cashier is told', () => {
    const r = checkVoucher(giftVoucher({ balanceMinor: 500_000, partialUse: false }), bill());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r).toMatchObject({ applyMinor: 350_000, balanceAfterMinor: 0, forfeitMinor: 150_000 });
      expect(r.warnings.join(' ')).toMatch(/one visit/);
    }
  });

  it('never takes more than is still due, nor more than the per-visit cap', () => {
    expect(checkVoucher(giftVoucher(), bill({ dueMinor: 40_000 }))).toMatchObject({ ok: true, applyMinor: 40_000, balanceAfterMinor: 110_000 });
    expect(checkVoucher(giftVoucher({ maxPerVisitMinor: 100_000 }), bill())).toMatchObject({ ok: true, applyMinor: 100_000 });
  });

  it('a voucher for drinks only pays for the drinks', () => {
    const r = checkVoucher(giftVoucher({ categoryIds: ['drinks'] }), bill());
    expect(r).toMatchObject({ ok: true, applyMinor: 100_000 });
    expect(checkVoucher(giftVoucher({ productIds: ['tea'] }), bill())).toMatchObject({ ok: false, reason: 'NO_ELIGIBLE_ITEMS' });
    expect(eligibleAmount(bill().lines, { productIds: ['rice'], categoryIds: ['drinks'] })).toBe(350_000);
  });

  it('refuses with a reason the cashier can read', () => {
    const cases: [Partial<VoucherRules>, Partial<RedemptionContext>, string][] = [
      [{ status: 'CANCELLED' }, {}, 'CANCELLED'],
      [{ status: 'REDEEMED' }, {}, 'USED_UP'],
      [{ expiresOn: '2026-12-19' }, {}, 'EXPIRED'],
      [{ status: 'EXPIRED' }, {}, 'EXPIRED'],
      [{ campaignActive: false }, {}, 'CAMPAIGN_INACTIVE'],
      [{ startsOn: '2027-01-01' }, {}, 'NOT_STARTED'],
      [{ branchIds: ['BR2'] }, {}, 'WRONG_BRANCH'],
      [{ customerId: 'C9' }, { customerId: 'C1' }, 'WRONG_CUSTOMER'],
      [{ lockedTerminalId: 'T2' }, {}, 'OTHER_TERMINAL'],
      [{ maxUses: 1, usesCount: 1 }, {}, 'USED_UP'],
      [{ minBillMinor: 500_000 }, {}, 'MIN_BILL'],
      [{ balanceMinor: 0 }, {}, 'USED_UP'],
      [{}, { dueMinor: 0 }, 'NOTHING_DUE'],
    ];
    for (const [rules, ctx, reason] of cases) {
      const r = checkVoucher(giftVoucher(rules), bill(ctx));
      expect(r, reason).toMatchObject({ ok: false, reason });
      if (!r.ok) expect(r.message.length).toBeGreaterThan(10);
    }
    expect(checkVoucher(null, bill())).toMatchObject({ ok: false, reason: 'NOT_FOUND' });
  });

  it('the last day before expiry still works', () => {
    expect(checkVoucher(giftVoucher({ expiresOn: '2026-12-20' }), bill()).ok).toBe(true);
  });
});

describe('checkVoucher: discount vouchers', () => {
  it('only says whether it may be used; the promotion engine does the maths', () => {
    expect(checkVoucher(giftVoucher({ kind: 'DISCOUNT', balanceMinor: 0 }), bill())).toMatchObject({ ok: true, kind: 'DISCOUNT', applyMinor: 0 });
    expect(checkVoucher(giftVoucher({ kind: 'DISCOUNT', maxUses: 1, usesCount: 1 }), bill())).toMatchObject({ ok: false, reason: 'USED_UP' });
  });
});

describe('offline', () => {
  it('ONLINE_ONLY is never accepted offline', () => {
    expect(checkVoucher(giftVoucher({ offlinePolicy: 'ONLINE_ONLY' }), offline())).toMatchObject({ ok: false, reason: 'NEEDS_ONLINE' });
  });

  it('LIMITED takes at most the offline limit per till, and says it was checked offline', () => {
    const r = checkVoucher(giftVoucher({ balanceMinor: 500_000, offlineLimitMinor: 200_000 }), offline());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.applyMinor).toBe(200_000);
      expect(r.mode).toBe('OFFLINE');
      expect(r.warnings.join(' ')).toMatch(/Checked offline/);
      expect(r.warnings.join(' ')).toMatch(/Only part/);
    }
  });

  it('the same till cannot spend the same balance twice before it syncs', () => {
    const v = giftVoucher({ balanceMinor: 150_000, offlinePolicy: 'TRUST' });
    expect(checkVoucher(v, offline({ localUsedMinor: 150_000, localUses: 1 }))).toMatchObject({ ok: false, reason: 'USED_UP' });
    const single = giftVoucher({ kind: 'DISCOUNT', maxUses: 1, offlinePolicy: 'TRUST' });
    expect(checkVoucher(single, offline({ localUses: 1 }))).toMatchObject({ ok: false, reason: 'USED_UP' });
  });

  it('LIMITED stops when this till has used its offline allowance', () => {
    const v = giftVoucher({ balanceMinor: 500_000, offlineLimitMinor: 200_000 });
    expect(checkVoucher(v, offline({ localUsedMinor: 200_000 }))).toMatchObject({ ok: false, reason: 'OFFLINE_LIMIT_REACHED' });
  });

  it('TERMINAL_LOCKED works only on its own till', () => {
    const v = giftVoucher({ offlinePolicy: 'TERMINAL_LOCKED', lockedTerminalId: 'T1' });
    expect(checkVoucher(v, offline()).ok).toBe(true);
    expect(checkVoucher(v, offline({ terminalId: 'T2' }))).toMatchObject({ ok: false, reason: 'OTHER_TERMINAL' });
    expect(offlineDecision(giftVoucher({ offlinePolicy: 'TERMINAL_LOCKED' }), offline())).toMatchObject({ allowed: false, reason: 'NEEDS_ONLINE' });
  });

  it('a cache older than 24 hours, or never pulled, needs the internet', () => {
    expect(checkVoucher(giftVoucher({ offlinePolicy: 'TRUST' }), offline({ cachePulledAt: new Date(NOW - VOUCHER_CACHE_MAX_AGE_MS - 1).toISOString() }))).toMatchObject({ ok: false, reason: 'NEEDS_ONLINE' });
    expect(checkVoucher(giftVoucher({ offlinePolicy: 'TRUST' }), offline({ cachePulledAt: null }))).toMatchObject({ ok: false, reason: 'NEEDS_ONLINE' });
  });
});

describe('settleRedemptions: two tills offline with one voucher', () => {
  it('applies in till time order; the one the balance cannot cover is flagged, balance never negative', () => {
    // Till 2's sale arrives first but happened later.
    const r = settleRedemptions(150_000, null, [
      { id: 'b', redeemedAt: '2026-12-20T12:05:00Z', amountMinor: 150_000 },
      { id: 'a', redeemedAt: '2026-12-20T12:00:00Z', amountMinor: 100_000 },
    ]);
    expect(r.balanceMinor).toBe(0);
    expect(r.results).toEqual([
      { id: 'a', status: 'VALID', coveredMinor: 100_000, overdrawnMinor: 0, balanceAfterMinor: 50_000, flagReason: null },
      { id: 'b', status: 'FLAGGED', coveredMinor: 50_000, overdrawnMinor: 100_000, balanceAfterMinor: 0, flagReason: 'OVERDRAWN' },
    ]);
  });

  it('a single-use voucher used on two tills: the second is flagged', () => {
    const r = settleRedemptions(150_000, 1, [
      { id: 'x', redeemedAt: '2026-12-20T12:00:00Z', amountMinor: 150_000 },
      { id: 'y', redeemedAt: '2026-12-20T12:01:00Z', amountMinor: 150_000 },
    ]);
    expect(r.results.map((x) => [x.id, x.status, x.flagReason])).toEqual([
      ['x', 'VALID', null],
      ['y', 'FLAGGED', 'TOO_MANY_USES'],
    ]);
  });

  it('a refunded order gives its use back, so the later one becomes valid', () => {
    const r = settleRedemptions(150_000, 1, [
      { id: 'x', redeemedAt: '2026-12-20T12:00:00Z', amountMinor: 150_000, reversed: true },
      { id: 'y', redeemedAt: '2026-12-20T12:01:00Z', amountMinor: 150_000 },
    ]);
    expect(r.results.map((x) => x.status)).toEqual(['REVERSED', 'VALID']);
    expect(r.balanceMinor).toBe(0);
  });

  it('gives the same answer whatever order the tills sync in', () => {
    const items = [
      { id: '1', redeemedAt: '2026-12-20T09:00:00Z', amountMinor: 70_000 },
      { id: '2', redeemedAt: '2026-12-20T09:00:00Z', amountMinor: 70_000 },
      { id: '3', redeemedAt: '2026-12-20T08:00:00Z', amountMinor: 70_000 },
    ];
    const a = settleRedemptions(150_000, null, items);
    const b = settleRedemptions(150_000, null, [...items].reverse());
    expect(a).toEqual(b);
    expect(a.results.map((x) => x.id)).toEqual(['3', '1', '2']);
  });
});
