export interface HealthPayload {
  status: "ok";
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
}

export interface HealthOptions {
  version?: string;
  now?: Date;
  uptimeSeconds?: number;
}

export function createHealthPayload(service: string, options: HealthOptions = {}): HealthPayload {
  const now = options.now ?? new Date();
  const version = options.version ?? process.env.APP_VERSION ?? "0.0.0";
  const uptimeSeconds = options.uptimeSeconds ?? Math.round(process.uptime());

  return {
    status: "ok",
    service,
    version,
    timestamp: now.toISOString(),
    uptimeSeconds,
  };
}
