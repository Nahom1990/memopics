import { randomBytes } from "node:crypto";

/** Crockford base32 alphabet: no I, L, O or U. */
export const CROCKFORD_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const PAYLOAD_LENGTH = 8;
const VALID_PATTERN = /^[0-9A-HJKMNP-TV-Z]+$/;

export class OrderCodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrderCodeError";
  }
}

function normaliseAlphabetChar(char: string): string {
  const upper = char.toUpperCase();
  if (upper === "I" || upper === "L") return "1";
  if (upper === "O") return "0";
  return upper;
}

export function orderCodeChecksum(payload: string): string {
  let sum = 0;
  for (let index = 0; index < payload.length; index += 1) {
    const value = CROCKFORD_ALPHABET.indexOf(payload[index]!);
    if (value < 0) throw new OrderCodeError("Order code contains an unsupported character.");
    sum = (sum * 31 + value * (index + 1)) % CROCKFORD_ALPHABET.length;
  }
  return CROCKFORD_ALPHABET[sum]!;
}

export interface GenerateOrderCodeOptions {
  prefix?: string;
  random?: (size: number) => Buffer;
}

function canonicalPrefix(prefix = "LUMA"): string {
  const upper = prefix.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,12}$/.test(upper)) {
    throw new OrderCodeError("Order prefix must be 2–12 letters or numbers.");
  }
  return upper;
}

export function formatOrderCode(prefix: string, payload: string): string {
  if (payload.length !== PAYLOAD_LENGTH || !VALID_PATTERN.test(payload)) {
    throw new OrderCodeError("Order code payload is invalid.");
  }
  const check = orderCodeChecksum(payload);
  return `${prefix}-${payload.slice(0, 4)}-${payload.slice(4)}-${check}`;
}

export function generateOrderCode(options: GenerateOrderCodeOptions = {}): string {
  const prefix = canonicalPrefix(options.prefix);
  const bytes = (options.random ?? randomBytes)(PAYLOAD_LENGTH * 2);
  let payload = "";
  let cursor = 0;
  while (payload.length < PAYLOAD_LENGTH) {
    if (cursor >= bytes.length) throw new OrderCodeError("Random source was too short.");
    const byte = bytes[cursor++]!;
    // Reject values that would bias the alphabet distribution (256 % 32 === 0,
    // kept explicit so a future alphabet change cannot silently bias output).
    if (byte >= 256 - (256 % CROCKFORD_ALPHABET.length)) continue;
    payload += CROCKFORD_ALPHABET[byte % CROCKFORD_ALPHABET.length]!;
  }
  return formatOrderCode(prefix, payload);
}

/** Parse messy customer input (spaces, lowercase, missing dashes) and verify check. */
export function parseOrderCode(input: string, expectedPrefix?: string): string {
  const raw = input.replace(/[\s\-_]/g, "").toUpperCase();
  const prefix = canonicalPrefix(expectedPrefix);
  if (!raw.startsWith(prefix)) throw new OrderCodeError("Order code prefix is invalid.");
  const compact = raw
    .slice(prefix.length)
    .split("")
    .map((char) => normaliseAlphabetChar(char))
    .join("");
  const payload = compact.slice(0, PAYLOAD_LENGTH);
  const check = compact.slice(PAYLOAD_LENGTH);
  if (payload.length !== PAYLOAD_LENGTH || check.length !== 1 || !VALID_PATTERN.test(payload)) {
    throw new OrderCodeError("Order code has the wrong length.");
  }
  if (orderCodeChecksum(payload) !== check) {
    throw new OrderCodeError("Order code check character did not match.");
  }
  return formatOrderCode(prefix, payload);
}

export function isValidOrderCode(input: string, expectedPrefix?: string): boolean {
  try {
    parseOrderCode(input, expectedPrefix);
    return true;
  } catch {
    return false;
  }
}
