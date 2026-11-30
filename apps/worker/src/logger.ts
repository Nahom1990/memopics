import { createLogger } from "@photobook/config/logger";

import { workerEnv } from "./env";

export const logger = createLogger({
  name: "worker",
  level: workerEnv.LOG_LEVEL,
  pretty: workerEnv.NODE_ENV === "development",
});
