import { defaultProductRules, type ProductRules } from "./rules";

export interface UploadPartPlan {
  partNumber: number;
  offset: number;
  sizeBytes: number;
}

export function planUploadParts(
  totalBytes: number,
  partSizeBytes: number = defaultProductRules.upload.partSizeBytes,
  maxPartCount: number = defaultProductRules.upload.maxPartCount,
): UploadPartPlan[] {
  if (!Number.isSafeInteger(totalBytes) || totalBytes <= 0) {
    throw new Error("File size must be a positive integer.");
  }
  if (!Number.isSafeInteger(partSizeBytes) || partSizeBytes <= 0) {
    throw new Error("Part size must be a positive integer.");
  }

  const count = Math.ceil(totalBytes / partSizeBytes);
  if (count > maxPartCount) {
    throw new Error(`File needs ${count} parts, above the ${maxPartCount} part limit.`);
  }

  return Array.from({ length: count }, (_, index) => {
    const offset = index * partSizeBytes;
    return {
      partNumber: index + 1,
      offset,
      sizeBytes: Math.min(partSizeBytes, totalBytes - offset),
    };
  });
}

export interface RetryOptions {
  attempts: number;
  baseMs: number;
  maxMs: number;
  jitter: number;
}

export function retryDelayMs(
  attempt: number,
  options: RetryOptions = {
    attempts: defaultProductRules.upload.retryAttempts,
    baseMs: defaultProductRules.upload.retryBaseMs,
    maxMs: defaultProductRules.upload.retryMaxMs,
    jitter: defaultProductRules.upload.retryJitter,
  },
  random: () => number = Math.random,
): number {
  const safeAttempt = Math.max(0, Math.min(attempt, options.attempts));
  const exponential = Math.min(options.maxMs, options.baseMs * 2 ** safeAttempt);
  const spread = exponential * options.jitter;
  const jitter = (random() * 2 - 1) * spread;
  return Math.max(0, Math.round(exponential + jitter));
}

export interface RetryDecision {
  retry: boolean;
  delayMs: number;
}

export function retryDecision(
  attempt: number,
  options: RetryOptions = {
    attempts: defaultProductRules.upload.retryAttempts,
    baseMs: defaultProductRules.upload.retryBaseMs,
    maxMs: defaultProductRules.upload.retryMaxMs,
    jitter: defaultProductRules.upload.retryJitter,
  },
  random: () => number = Math.random,
): RetryDecision {
  if (attempt >= options.attempts) return { retry: false, delayMs: 0 };
  return { retry: true, delayMs: retryDelayMs(attempt, options, random) };
}

export function validateFileForUpload(
  input: { sizeBytes: number; mimeType: string; currentPhotoCount: number },
  rules: ProductRules = defaultProductRules,
): string | null {
  const accepted = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
  if (!accepted.has(input.mimeType.toLowerCase())) {
    return "That file type isn't supported. Add a JPEG, PNG, HEIC or WebP photo.";
  }
  if (input.sizeBytes <= 0) return "That file is empty.";
  if (input.sizeBytes > rules.upload.maxFileBytes) {
    return `That photo is larger than ${Math.floor(rules.upload.maxFileBytes / (1024 * 1024))} MB.`;
  }
  if (input.currentPhotoCount >= rules.upload.maxPhotos) {
    return `A project can hold up to ${rules.upload.maxPhotos} photos.`;
  }
  return null;
}
