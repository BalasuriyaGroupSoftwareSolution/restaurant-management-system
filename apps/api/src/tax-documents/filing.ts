import { FakeFilingAdapter, type FilingAdapter, type FilingDocument } from '@dineflow/tax-core';
import { dineflowFilingCsv, RamisStubAdapter } from '@dineflow/tax-country-lk';

/** How each country files documents with its tax authority. */
export interface CountryFiling {
  adapter: FilingAdapter;
  /** CSV of documents for manual filing, in DineFlow's own layout (not the authority's template). */
  csv(docs: readonly FilingDocument[]): string;
}

export const COUNTRY_FILING = Symbol('COUNTRY_FILING');
export type CountryFilingMap = ReadonlyMap<string, CountryFiling>;

/**
 * RAMIS_ADAPTER=stub (default): the RAMIS link is not connected, because IRD
 * has not published the Web API specification. Documents wait for manual
 * filing. RAMIS_ADAPTER=fake: a test double for tests and demos, refused in
 * production so it can never stand in for IRD.
 */
export function countryFilingFromEnv(env: NodeJS.ProcessEnv = process.env): CountryFilingMap {
  const mode = env.RAMIS_ADAPTER ?? 'stub';
  let adapter: FilingAdapter;
  if (mode === 'fake') {
    if (env.NODE_ENV === 'production') throw new Error('RAMIS_ADAPTER=fake is a test double and is refused in production');
    adapter = new FakeFilingAdapter('RAMIS test double (not IRD)');
  } else if (mode === 'stub') {
    adapter = new RamisStubAdapter();
  } else {
    throw new Error(`Unknown RAMIS_ADAPTER ${mode}; use stub or fake`);
  }
  return new Map([['LK', { adapter, csv: dineflowFilingCsv }]]);
}

/** A date (YYYY-MM-DD) in a time zone. */
export function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
