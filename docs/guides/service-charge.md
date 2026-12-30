# Service charge

Each branch sets its own service charge: **Restaurant setup > Branches > Change**.

- 0 to 30%. New and existing branches start at **0%**, which adds nothing and shows nothing.
- It applies to dine-in orders. Takeaway and delivery can be ticked too.
- It is worked out on the bill after all discounts, by the shared tax engine (`packages/tax-core`).
- An order keeps the rate it started with. A new rate is used for new orders.
- Loyalty limits and the smallest online order count the items only. Reports, points earned and
  royalties count the service charge as part of the sales. The accounts post it to 4010 Service charge.
- Tills need this version of DineFlow POS. Update every till in a branch before setting a rate above 0%.

## VAT: to be confirmed

DineFlow gives the service charge the same VAT as the items on the bill. This is an assumption, not
confirmed by a tax adviser or the IRD. If it is wrong, change `serviceCharge` in
`packages/tax-country-lk/src/index.ts`. SSCL is not handled.
