import { describe, expect, it } from 'vitest';
import { rateOn, TaxCategory, validatePack } from '@dineflow/tax-core';
import { dineflowFilingCsv, LK_DOCUMENT_RULES, LK_GOLDEN_CASES, RamisStubAdapter, runGoldenCase, SRI_LANKA_PACK } from './index.js';

describe('Sri Lanka pack', () => {
  it('is internally consistent', () => {
    expect(validatePack(SRI_LANKA_PACK)).toEqual([]);
  });

  it('uses 18% standard VAT from 1 January 2024', () => {
    expect(rateOn(SRI_LANKA_PACK, TaxCategory.STANDARD, '2024-01-01').rateBasisPoints).toBe(1800);
    expect(rateOn(SRI_LANKA_PACK, TaxCategory.STANDARD, '2026-12-05').rateBasisPoints).toBe(1800);
  });

  it('has no rate before the first recorded one, rather than guessing', () => {
    expect(() => rateOn(SRI_LANKA_PACK, TaxCategory.STANDARD, '2023-12-31')).toThrow();
  });

  it('uses LKR with 2 decimals in Asia/Colombo', () => {
    expect(SRI_LANKA_PACK).toMatchObject({ currencyCode: 'LKR', currencyDecimals: 2, timeZone: 'Asia/Colombo' });
  });

  describe('golden cases (also run by the API and the POS)', () => {
    for (const c of LK_GOLDEN_CASES) {
      it(`${c.name}: ${c.why}`, () => {
        const { actual, expected } = runGoldenCase(SRI_LANKA_PACK, c);
        expect(actual).toEqual(expected);
      });
    }
  });
});

describe('Sri Lanka document rules (Stage 10)', () => {
  const r = LK_DOCUMENT_RULES;

  it('numbers tax invoices YYMMM_QQQQ_XXXXX from the issue date', () => {
    expect(r.formatNumber('TAX_INVOICE', { seriesCode: 'BR03', seq: 1, issueDate: '2026-07-01' })).toBe('26JUL_BR03_00001');
    expect(r.formatNumber('TAX_INVOICE', { seriesCode: 'BR03', seq: 123456, issueDate: '2027-01-31' })).toBe('27JAN_BR03_123456');
  });

  it('gives credit notes their own series', () => {
    expect(r.seriesCode('CREDIT_NOTE', 'br03')).toBe('BR03CN');
    expect(r.formatNumber('CREDIT_NOTE', { seriesCode: 'BR03CN', seq: 7, issueDate: '2026-12-04' })).toBe('26DEC_BR03CN_00007');
    expect(() => r.seriesCode('CREDIT_NOTE', 'ABCDEFGHIJKLMN')).toThrow(/1 to 15/);
  });

  it('rejects numbers that break the gazette format', () => {
    expect(r.numberProblem('TAX_INVOICE', '26JUL_BR03_00001')).toBeNull();
    expect(r.numberProblem('TAX_INVOICE', '26JUL_BR 03_00001')).toMatch(/YYMMM/);
    expect(r.numberProblem('TAX_INVOICE', '26JLY_BR03_00001')).toMatch(/YYMMM/);
    expect(r.numberProblem('TAX_INVOICE', '26JUL_BR03_0000A')).toMatch(/YYMMM/);
    expect(r.numberProblem('TAX_INVOICE', `26JUL_ABCDEFGHIJKLMNO_${'1'.repeat(20)}`)).toMatch(/40/);
  });

  it('numbers commercial invoices apart from the IRD series', () => {
    expect(r.formatNumber('COMMERCIAL_INVOICE', { seriesCode: 'BR03', seq: 5, issueDate: '2026-12-04' })).toBe('CI-BR03-000005');
  });

  it('checks a TIN has 9 digits and prints dates MM/DD/YYYY', () => {
    expect(r.tinProblem('123456789')).toBeNull();
    expect(r.tinProblem('12345678')).not.toBeNull();
    expect(r.tinProblem('12345678V')).not.toBeNull();
    expect(r.formatDate('2026-12-04')).toBe('12/04/2026');
  });

  it('is attached to the pack', () => {
    expect(SRI_LANKA_PACK.documents).toBe(LK_DOCUMENT_RULES);
  });
});

describe('RAMIS stub and CSV (Stage 10)', () => {
  it('never pretends a document reached RAMIS', async () => {
    const stub = new RamisStubAdapter();
    expect(stub.enabled).toBe(false);
    await expect(stub.submit({} as never)).rejects.toThrow(/not available/);
  });

  it('exports CSV with MM/DD/YYYY dates and no formula injection', () => {
    const csv = dineflowFilingCsv([
      {
        id: 'd1',
        type: 'TAX_INVOICE',
        documentNumber: '26DEC_BR03_00001',
        issueDate: '2026-12-04',
        supplyDate: '2026-12-03',
        supplier: { tin: '123456789', name: 'A', address: 'X' },
        buyer: { tin: '987654321', name: '=HYPERLINK("x")', address: '1, Main St' },
        netMinor: 152542,
        taxMinor: 27458,
        totalMinor: 180000,
        currencyCode: 'LKR',
        relatesToNumber: null,
      },
    ]);
    const [header, row] = csv.split('\r\n');
    expect(header).toMatch(/^document_type,document_number,issue_date/);
    expect(row).toBe(`TAX_INVOICE,26DEC_BR03_00001,12/04/2026,12/03/2026,123456789,987654321,"'=HYPERLINK(""x"")","1, Main St",1525.42,274.58,1800.00,LKR,`);
  });
});
