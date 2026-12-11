/**
 * A customer's state. INACTIVE customers stay in the history but are not
 * offered on the till. ERASED customers had their personal data removed on
 * request: only the id stays, so past sales still add up.
 */
export const CustomerStatus = {
  Active: "ACTIVE",
  Inactive: "INACTIVE",
  Erased: "ERASED",
} as const;
export type CustomerStatus = (typeof CustomerStatus)[keyof typeof CustomerStatus];

/** How the customer prefers to be contacted. NONE = do not contact. */
export const ContactChannel = {
  Sms: "SMS",
  WhatsApp: "WHATSAPP",
  Email: "EMAIL",
  Phone: "PHONE",
  None: "NONE",
} as const;
export type ContactChannel = (typeof ContactChannel)[keyof typeof ContactChannel];

/**
 * A customer as the tills keep it (GET /sync/customers). Fields after
 * `updatedAt` were added for customer intelligence; a till older than that
 * ignores them, and the cloud fills them in when a till leaves them out.
 */
export interface CustomerRecord {
  id: string;
  name: string;
  phone: string;
  phoneNormalized: string;
  deliveryAddress: string | null;
  updatedAt: string;
  /** Short number staff can read out, e.g. C00042. */
  code?: string | null;
  email?: string | null;
  status?: CustomerStatus;
  marketingConsent?: boolean;
  /** Paid orders the cloud knows of (for "first purchase" offers offline). */
  paidOrders?: number;
  /** Customer group keys (e.g. VIP, REGULAR) the customer is in now. */
  segments?: string[];
  /** Loyalty points balance (Stage 10); null when the customer has no loyalty account. */
  loyaltyPoints?: number | null;
  loyaltyTier?: string | null;
}

/** Makes partial phone searches match locally or internationally formatted input. */
export function customerPhoneSearchKey(
  phone: string,
  countryCode: string,
): string {
  let digits = phone.replace(/\D/g, "");
  if (countryCode === "LK") {
    if (digits.startsWith("0094")) digits = digits.slice(4);
    else if (digits.startsWith("94")) digits = digits.slice(2);
    if (digits && !digits.startsWith("0")) digits = `0${digits}`;
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }

  return digits;
}

/** Removes formatting and normalizes Sri Lankan local/international phone forms. */
export function normalizeCustomerPhone(
  phone: string,
  countryCode: string,
): string {
  const digits = customerPhoneSearchKey(phone, countryCode);
  if (digits.length < 7 || digits.length > 15) {
    throw new Error("Enter a valid phone number.");
  }
  return digits;
}

/** Checks an e-mail address loosely (one @, a dot in the domain, no spaces). */
export function isPlausibleEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

/** "C00042": the customer number shown to staff. */
export function customerCode(seq: number): string {
  return `C${String(seq).padStart(5, "0")}`;
}

/**
 * What a till shows about a selected customer (GET /sync/customers/:id/summary).
 * The till shows it only to staff with the customer.view permission.
 */
export interface CustomerSummary {
  customerId: string;
  /** "CLOUD" = every branch, worked out by the cloud; "THIS_TILL" = only this till's orders (offline). */
  source: "CLOUD" | "THIS_TILL";
  orders: number;
  totalSpendMinor: number;
  averageOrderMinor: number;
  firstPurchaseAt: string | null;
  lastPurchaseAt: string | null;
  favouriteProducts: { id: string; name: string; orders: number }[];
  /** Customer group keys the customer is in (e.g. VIP, REGULAR). */
  segments: string[];
}
