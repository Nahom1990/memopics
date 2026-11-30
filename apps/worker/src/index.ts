import { buildWorkerApp } from "./app";
import { workerEnv } from "./env";
import { initSentry } from "./observability";

const sentryEnabled = initSentry(workerEnv);
const app = await buildWorkerApp();

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, "worker shutting down");
  try {
    await app.close();
    process.exit(0);
  } catch (error) {
    app.log.error({ err: error }, "worker shutdown failed");
    process.exit(1);
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

try {
  await app.listen({ host: workerEnv.HOST, port: workerEnv.WORKER_PORT });
  app.log.info(
    { port: workerEnv.WORKER_PORT, sentryEnabled },
    "worker skeleton ready; image and render jobs arrive in later phases",
  );
} catch (error) {
  app.log.error({ err: error }, "failed to start worker");
  process.exit(1);
}
