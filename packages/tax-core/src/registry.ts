import type { CountryTaxPack } from './pack.js';

/**
 * Country packs register themselves here; the API and POS look a pack up by
 * the tenant's country. A country with no pack cannot have VAT documents.
 */
export class TaxPackRegistry {
  private readonly packs = new Map<string, CountryTaxPack>();

  register(pack: CountryTaxPack): this {
    this.packs.set(pack.countryCode.toUpperCase(), pack);
    return this;
  }

  get(countryCode: string): CountryTaxPack | undefined {
    return this.packs.get(countryCode.toUpperCase());
  }

  require(countryCode: string): CountryTaxPack {
    const pack = this.get(countryCode);
    if (!pack) throw new Error(`No tax pack for country ${countryCode}`);
    return pack;
  }

  countries(): string[] {
    return [...this.packs.keys()].sort();
  }
}
