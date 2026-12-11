export interface CustomerRecord {
  id: string;
  name: string;
  phone: string;
  phoneNormalized: string;
  deliveryAddress: string | null;
  updatedAt: string;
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
