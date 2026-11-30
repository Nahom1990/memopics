import "server-only";

import { createLogger } from "@photobook/config/logger";

import { serverEnv } from "@/env";

export const logger = createLogger({
  name: "web",
  level: serverEnv.LOG_LEVEL,
  pretty: process.env.NODE_ENV === "development",
});
