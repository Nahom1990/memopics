import { parsePhoneNumberFromString } from "libphonenumber-js";

export class PhoneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PhoneError";
  }
}

export function normalisePhone(input: string, defaultCountry: "ET" | string = "ET"): string {
  const trimmed = input.trim();
  if (trimmed.length < 6 || trimmed.length > 40) {
    throw new PhoneError("Enter a valid mobile or phone number with its area or country code.");
  }
  const parsed = parsePhoneNumberFromString(trimmed, defaultCountry as never);
  if (!parsed || !parsed.isValid()) {
    throw new PhoneError("Enter a valid mobile or phone number with its area or country code.");
  }
  return parsed.number; // E.164, e.g. +251911234567
}

export function displayPhone(e164: string): string {
  const parsed = parsePhoneNumberFromString(e164);
  return parsed ? parsed.formatInternational() : e164;
}
