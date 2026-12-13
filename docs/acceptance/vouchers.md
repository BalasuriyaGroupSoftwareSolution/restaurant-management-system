# Acceptance tests: vouchers, bulk generation and corporate benefits

Branch `feat/vouchers-corporate`. Plan and design:
[`vouchers-and-corporate-benefits.md`](../vouchers-and-corporate-benefits.md).
Each stage adds its own section here as it is built.

## Stage 1: voucher engine (`packages/voucher-core`)

Pure TypeScript, no database, used later by both the till and the cloud. It
holds secure code generation, reading typed and scanned codes, the voucher
checks, the stored-value maths, the offline rules and the rule for settling
two tills that used the same voucher offline.

### Files

| File | What it does |
| --- | --- |
| `packages/voucher-core/src/codes.ts` | `generateCode`, `generateCodes`, `parseCode`, `formatCode`, `qrPayload` |
| `packages/voucher-core/src/types.ts` | Voucher kinds, statuses, offline policies, refusal reasons |
| `packages/voucher-core/src/check.ts` | `checkVoucher`, `eligibleAmount`, `offlineDecision` |
| `packages/voucher-core/src/conflicts.ts` | `settleRedemptions` (two tills, one voucher) |
| `packages/voucher-core/src/voucher.spec.ts` | 26 tests |

### Step by step (PowerShell, from the repository folder)

1. Get the branch and install.

   ```powershell
   cd C:\dev\BalasuriyaGroup\dineflow
   git switch feat/vouchers-corporate
   pnpm install
   ```

   Expected: `Done in ...`, no errors (the deprecation and peer warnings were there before).

2. Run the tests.

   ```powershell
   pnpm --filter @dineflow/voucher-core test
   ```

   Expected: `Test Files 1 passed (1)` and `Tests 26 passed (26)`.

3. Build the package (the API and the till import the built copy).

   ```powershell
   pnpm --filter @dineflow/voucher-core build
   ```

   Expected: no output after `tsc -p tsconfig.json`; a `dist` folder appears in `packages/voucher-core`.

4. Try it by hand: make five codes and read one back.

   ```powershell
   node --input-type=module -e "import('./packages/voucher-core/dist/index.js').then(v => { const c = v.generateCodes(5, 'NY27'); c.forEach(x => console.log(v.formatCode(x))); console.log(v.parseCode(c[0].toLowerCase())); console.log(v.parseCode(c[0].slice(0, -1) + 'A')) })"
   ```

   Expected: five lines like `NY27-K7QM-3XRT-9PWA-C`, all different, with no `0`, `O`, `1`, `I` or `L`;
   then `{ ok: true, code: 'NY27-...', ... }` for the lower-case copy, and usually
   `{ ok: false, reason: 'BAD_CHECK', ... }` for the copy with a changed last character
   (if the last character was already `A`, it reads back as OK: run it again).

### What the tests prove

| # | Requirement | Test | Passes when |
| --- | --- | --- | --- |
| V1.1 | Secure, unpredictable codes | `codes` | 12 characters from the CSPRNG, no look-alikes, no shared starts between consecutive codes |
| V1.2 | Duplicate code prevention | `codes` | 1,000 codes all different; a code that already exists is skipped |
| V1.3 | QR / barcode identification | `codes` | Grouped, lower-case, spaced and `DFV1:` QR forms all read as the same code |
| V1.4 | Typing mistakes | `codes` | One wrong character or two swapped neighbours is caught before any lookup |
| V1.5 | Valid redemption | `checkVoucher: stored value` | Bill 3,500, voucher 1,500: 1,500 taken, 2,000 left to pay |
| V1.6 | Partial and full redemption | `checkVoucher: stored value` | Partial keeps the rest; full redemption loses the rest and warns the cashier |
| V1.7 | Invalid, expired, cancelled, used | `checkVoucher: stored value` | 13 refusals, each with a plain message |
| V1.8 | Branch and product restrictions | `checkVoucher: stored value` | Wrong branch refused; drinks-only voucher pays only for drinks |
| V1.9 | Offline safeguards | `offline` | Online-only refused offline; limited per till; locked to one till; same till cannot spend twice; cache older than 24 h refused |
| V1.10 | Multiple-terminal conflicts | `settleRedemptions` | Applied in till time order, second one flagged, balance never negative, refund gives the use back, same result in any sync order |
