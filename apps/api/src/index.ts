import { buildApp } from "./app";
import { env } from "./env";
import { initSentry } from "./observability";

const sentryEnabled = initSentry(env);
const app = await buildApp();

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, "shutting down");
  try {
    await app.close();
    process.exit(0);
  } catch (error) {
    app.log.error({ err: error }, "graceful shutdown failed");
    process.exit(1);
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
process.on("unhandledRejection", (reason) => {
  app.log.error({ err: reason }, "unhandled rejection");
});

try {
  await app.listen({ host: env.HOST, port: env.PORT });
  app.log.info({ port: env.PORT, sentryEnabled }, "api ready");
} catch (error) {
  app.log.error({ err: error }, "failed to start api");
  process.exit(1);
}
