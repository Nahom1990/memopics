import { createLogger } from "@photobook/config/logger";

import { env } from "./env";

export const logger = createLogger({
  name: "api",
  level: env.LOG_LEVEL,
  pretty: env.NODE_ENV === "development",
});
