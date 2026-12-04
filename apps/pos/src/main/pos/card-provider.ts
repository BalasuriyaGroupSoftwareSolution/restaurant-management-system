/**
 * A card payment provider connected to DineFlow (for example a bank's or a
 * payment company's online API). None is connected yet: which provider, and
 * its API, is a business decision still to make.
 *
 * Rules every provider must follow:
 * - A payment is APPROVED only when the provider says so.
 * - No answer (timeout, network) means PENDING, never approved. The till then
 *   asks the provider again with `status()`; the cashier must not charge again.
 * - Card payments through a provider need the internet. Offline, the till
 *   offers cash or the bank's own card machine instead.
 */
export interface CardProvider {
  readonly name: string;
  /** Whether a provider is set up on this till. */
  configured(): boolean;
  charge(request: { paymentId: string; amountMinor: number; currencyCode: string }): Promise<CardResult>;
  /** Asks again about a payment that got no answer. */
  status(paymentId: string): Promise<CardResult>;
}

export type CardResult = { status: 'APPROVED'; reference: string; cardLast4: string | null } | { status: 'DECLINED'; reason: string } | { status: 'PENDING' };

/** The default: no provider connected, so CARD_INTEGRATED is not offered. */
export class NoCardProvider implements CardProvider {
  readonly name = 'none';
  configured() {
    return false;
  }
  charge(): Promise<CardResult> {
    return Promise.reject(new Error('No card provider is connected'));
  }
  status(): Promise<CardResult> {
    return Promise.reject(new Error('No card provider is connected'));
  }
}
