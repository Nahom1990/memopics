import { buildWorkerApp } from "./app";
import { workerEnv } from "./env";
import { initSentry } from "./observability";
import { startWorkers } from "./queues";

const sentryEnabled = initSentry(workerEnv);
const app = await buildWorkerApp();
const workers = startWorkers({
  info: (context, message) => app.log.info(context, message),
  warn: (context, message) => app.log.warn(context, message),
  error: (context, message) => app.log.error(context, message),
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, "worker shutting down");
  try {
    await workers?.close();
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
    { port: workerEnv.WORKER_PORT, sentryEnabled, queues: Boolean(workers) },
    "worker ready for image and cleanup jobs",
  );
} catch (error) {
  app.log.error({ err: error }, "failed to start worker");
  process.exit(1);
}
