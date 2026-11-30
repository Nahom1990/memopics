import { z } from "zod";

export const nodeEnvSchema = z.enum(["development", "test", "production"]);

export const logLevelSchema = z.enum([
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
]);

export type LogLevel = z.infer<typeof logLevelSchema>;

/** Treat empty strings from .env files as "not set". */
export const emptyStringToUndefined = (value: unknown): unknown => {
  if (typeof value === "string" && value.trim() === "") {
    return undefined;
  }
  return value;
};

export const optionalUrl = z.preprocess(emptyStringToUndefined, z.url().optional());

export const optionalString = z.preprocess(emptyStringToUndefined, z.string().min(1).optional());

export const baseServerEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema.default("development"),
  APP_VERSION: z.string().min(1).default("0.0.0"),
  LOG_LEVEL: logLevelSchema.default("info"),
  SENTRY_DSN: optionalUrl,
});

export type BaseServerEnv = z.infer<typeof baseServerEnvSchema>;

/**
 * Validate process environment with a Zod schema.
 *
 * Errors list variable names and messages only — never values — so secrets are
 * not leaked into logs or crash reports.
 */
export function parseEnv<T extends z.ZodType>(
  schema: T,
  source: Record<string, unknown> = process.env,
): z.output<T> {
  const result = schema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return result.data;
}
