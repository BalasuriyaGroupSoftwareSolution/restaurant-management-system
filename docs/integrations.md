# Connect outside services

| Service | State | What it needs |
| --- | --- | --- |
| Email | Ready | SMTP account ([go-live.md](go-live.md)) |
| PayHere, for restaurants' subscriptions | Ready | Merchant account ([go-live.md](go-live.md), step 6) |
| Ask DineFlow (AI assistant) | Ready | One key, below |
| Sign in with Google, Facebook, GitHub | Ready | A key pair each, below |
| Captcha on sign-in (Cloudflare Turnstile) | Ready | Two keys, below |
| Xero, QuickBooks | CSV import works | Nothing. A direct link is not built |
| SMS | Not built | Provider account and a small connector |
| WhatsApp | Not built | Meta account and a small connector |
| Guests paying online by card | Not built | A gateway account for each restaurant, and development |
| Card machine linked to the till | Not built | The bank's specification |
| IRD RAMIS | Not possible yet | IRD must publish its specification |

All keys go into `deploy\prod.env`; then run the deploy command. Never send keys by chat or email.

## Ask DineFlow

1. Open an account at console.anthropic.com with the company email. Add credit, and set a monthly spend limit.
2. Create an API key, and put it in `ANTHROPIC_API_KEY`. Leave `ASSISTANT_MODEL_ID` empty for the default.
3. The provider charges by use. Look at the usage page every week in the first month.

It reads a restaurant's own sales and stock to answer, and never changes anything. Tell restaurants that their questions and figures go to this provider.

## Sign-in buttons and captcha

Each is off while its lines are empty. The address each provider asks for starts with `https://api.<domain>/auth/`; the exact ones are in [`apps/api/docs/auth.md`](../apps/api/docs/auth.md).

| Lines | From |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | console.cloud.google.com |
| `FACEBOOK_CLIENT_ID`, `FACEBOOK_CLIENT_SECRET` | developers.facebook.com |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | github.com, Developer settings |
| `CAPTCHA_ENABLED=true`, `CAPTCHA_SITE_KEY`, `CAPTCHA_SECRET_KEY` | Cloudflare > Turnstile |

## Xero and QuickBooks

1. **Finance > Accounting export > Account codes:** type the restaurant's own codes once.
2. Choose the dates and branch, and press **Export CSV**. It holds one balanced journal for each day and branch.
3. In Xero, import it under Manual journals. In QuickBooks Online, import it as journal entries.

Build a direct link only when several restaurants ask for it. It needs a developer account with Xero or Intuit.

## SMS

Campaigns can be written and saved, but **Send** answers that no provider is connected. To connect one:

1. Open one company account with a Sri Lankan provider that has an API, for example Notify.lk, and get a sender name approved.
2. A developer adds the connector where `apps/api/src/marketing/marketing.service.ts` refuses SMS now. Consent and each plan's monthly limit are already checked.

## WhatsApp

1. Verify the company with Meta Business, add a phone number not used on WhatsApp, and get message templates approved.
2. A developer adds the connector in the same place, using Meta's WhatsApp Cloud API. Meta charges per message.

## Cards

- **Today:** the cashier types the amount on the bank's machine, and the approval number on the till.
- **Linked card machine:** ask the bank for its ECR specification and a test machine. The till has a place for it in `apps/pos/src/main/pos/card-provider.ts`.
- **Guests paying online:** the money belongs to the restaurant, so each restaurant needs its own gateway account. This is a new piece of development.

## RAMIS

The cloud already keeps every tax document in a queue. Until IRD publishes the specification, the restaurant exports the CSV, files it with IRD, and marks it **Filed manually**. Keep `RAMIS_ADAPTER=stub`.
