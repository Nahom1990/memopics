import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ENCRYPTED_SECRET_VERSION = "v1";

/**
 * Generate a 160-bit base32 TOTP secret. Base32 is the format every
 * authenticator app accepts for manual entry and QR provisioning.
 */
export function generateTwoFactorSecret(byteLength = 20): string {
  if (byteLength < 16) {
    throw new Error("TOTP secrets must be at least 128 bits.");
  }

  const bytes = randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

function decodeBase32(secret: string): Buffer {
  const normalised = secret.trim().replaceAll("=", "").toUpperCase();
  if (!/^[A-Z2-7]+$/.test(normalised)) {
    throw new Error("Invalid base32 TOTP secret.");
  }

  const bytes: number[] = [];
  let bits = 0;
  let value = 0;

  for (const character of normalised) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index === -1) {
      throw new Error("Invalid base32 TOTP secret.");
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

function keyFromSecret(secret: string): Buffer {
  const key = decodeBase32(secret);
  if (key.length < 16) {
    throw new Error("TOTP secrets must be at least 128 bits.");
  }
  return key;
}

/** RFC 6238 TOTP (SHA-1, six digits, 30-second period). */
export function generateTotpCode(
  secret: string,
  timestampMs: number = Date.now(),
  periodSeconds = 30,
  digits = 6,
): string {
  if (!Number.isFinite(timestampMs) || timestampMs < 0) {
    throw new Error("A valid timestamp is required.");
  }
  const counter = Math.floor(timestampMs / 1000 / periodSeconds);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuffer.writeUInt32BE(counter >>> 0, 4);

  const digest = createHmac("sha1", keyFromSecret(secret)).update(counterBuffer).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff);

  return String(binary % 10 ** digits).padStart(digits, "0");
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
}

/** Verify the current time step and one step either side for clock drift. */
export function verifyTotpCode(
  secret: string,
  code: string,
  options: { timestampMs?: number; window?: number; periodSeconds?: number; digits?: number } = {},
): boolean {
  const normalised = code.replace(/\s/g, "");
  const digits = options.digits ?? 6;
  if (!new RegExp(`^\\d{${digits}}$`).test(normalised)) return false;

  const timestampMs = options.timestampMs ?? Date.now();
  const window = options.window ?? 1;
  const periodSeconds = options.periodSeconds ?? 30;

  for (let offset = -window; offset <= window; offset += 1) {
    const candidate = generateTotpCode(
      secret,
      timestampMs + offset * periodSeconds * 1000,
      periodSeconds,
      digits,
    );
    if (safeEqual(candidate, normalised)) return true;
  }
  return false;
}

function encryptionKey(keyMaterial: string): Buffer {
  if (keyMaterial.length < 32) {
    throw new Error("The 2FA encryption key must be at least 32 characters.");
  }
  return createHash("sha256").update(keyMaterial).digest();
}

/**
 * Encrypt TOTP secrets at rest with AES-256-GCM. The key is derived from
 * AUTH_SECRET; rotating that secret requires re-enrolling 2FA.
 */
export function encryptTwoFactorSecret(secret: string, keyMaterial: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(keyMaterial), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    ENCRYPTED_SECRET_VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptTwoFactorSecret(value: string, keyMaterial: string): string {
  const [version, ivValue, tagValue, ciphertextValue] = value.split(".");
  if (version !== ENCRYPTED_SECRET_VERSION || !ivValue || !tagValue || !ciphertextValue) {
    throw new Error("Stored 2FA secret is not in a supported format.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(keyMaterial),
    Buffer.from(ivValue, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(ciphertextValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");

  if (!/^[A-Z2-7]{16,}$/.test(plaintext)) {
    throw new Error("Stored 2FA secret is malformed.");
  }
  return plaintext;
}

export function normaliseRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function recoveryCodeFromBytes(bytes: Buffer): string {
  let output = "";
  for (const byte of bytes) {
    output += RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length];
  }
  return `${output.slice(0, 5)}-${output.slice(5, 10)}`;
}

/**
 * Generate ten single-use recovery codes and their at-rest hashes. The
 * plaintext list is returned once and must never be stored.
 */
export function generateRecoveryCodes(
  count = 10,
  keyMaterial: string,
): { codes: string[]; hashes: string[] } {
  if (count < 1 || count > 50) {
    throw new Error("Recovery code count is out of range.");
  }
  const codes: string[] = [];
  const seen = new Set<string>();
  while (codes.length < count) {
    const code = recoveryCodeFromBytes(randomBytes(10));
    if (seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
  }
  return { codes, hashes: codes.map((code) => hashRecoveryCode(code, keyMaterial)) };
}

/** HMAC keeps recovery codes unreadable in a database dump. */
export function hashRecoveryCode(code: string, keyMaterial: string): string {
  if (keyMaterial.length < 32) {
    throw new Error("The recovery-code key must be at least 32 characters.");
  }
  return createHmac("sha256", keyMaterial).update(normaliseRecoveryCode(code)).digest("hex");
}

export function buildTotpUri(input: { secret: string; email: string; issuer?: string }): string {
  const issuer = input.issuer?.trim() || "Luma";
  const label = `${issuer}:${input.email}`;
  const params = new URLSearchParams({
    secret: input.secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}
