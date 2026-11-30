import { randomUUID } from "node:crypto";
import pino, { type Logger, type LoggerOptions } from "pino";

import type { LogLevel } from "./env";

export interface CreateLoggerOptions {
  name: string;
  level: LogLevel;
  pretty?: boolean;
}

export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers['set-cookie']",
  "password",
  "token",
  "secret",
  "*.password",
  "*.token",
  "*.secret",
  "*.authorization",
  "*.cookie",
];

export function createLogger({ name, level, pretty = false }: CreateLoggerOptions): Logger {
  const options: LoggerOptions = {
    name,
    level,
    base: { service: name },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: REDACT_PATHS,
      censor: "[redacted]",
    },
  };

  if (pretty) {
    options.transport = {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:standard",
        ignore: "pid,hostname",
      },
    };
  }

  return pino(options);
}

export function createRequestId(): string {
  return randomUUID();
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * Accept a caller-provided request id only when it is safe to log and echo.
 * Otherwise generate a fresh UUID.
 */
export function resolveRequestId(header: string | string[] | undefined): string {
  const candidate = Array.isArray(header) ? header[0] : header;
  if (candidate && REQUEST_ID_PATTERN.test(candidate)) {
    return candidate;
  }
  return createRequestId();
}
