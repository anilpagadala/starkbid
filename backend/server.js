import mongoose from "mongoose";
import { createServer } from "node:http";
import { createApp, createLogger } from "./app.js";
import { loadEnvironment, parseConfig } from "./configuration/env.js";
import { connection } from "./database/connection.js";
import { cloudMedia } from "./integrations/media.js";
import { localMailOutbox, localMediaStorage } from "./integrations/localAdapters.js";
import { createMailer } from "./integrations/mail.js";
import { attachSockets } from "./realtime/socket.js";
import { createProcessor, startWorker } from "./engine/worker.js";
import { verifySnapshotRead } from "./database/transactions.js";
import { enginePreflight } from "./engine/preflight.js";

const logger = createLogger();
let settings;
let server;
let sockets;
let stopWorker;
let draining = false;

async function shutdown() {
  if (draining) return;
  draining = true;
  const deadline = setTimeout(() => {
    logger.error({ event: "shutdown_timeout" });
    process.exit(1);
  }, 45000);
  deadline.unref();
  const workerStopped = stopWorker?.();
  if (sockets) await new Promise((resolve) => sockets.io.close(resolve));
  else if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await workerStopped;
  await mongoose.disconnect();
  clearTimeout(deadline);
}

try {
  loadEnvironment();
  settings = parseConfig(process.env);
} catch (error) {
  logger.error({ event: "invalid_configuration", message: error.message });
  process.exitCode = 1;
}

if (settings) {
  try {
    process.once("SIGTERM", () => void shutdown().catch(() => process.exit(1)));
    process.once("SIGINT", () => void shutdown().catch(() => process.exit(1)));
    await connection(settings);
    if (!draining) {
      let blocked = settings.engineEnabled && settings.workerEnabled
        ? await enginePreflight(mongoose.connection) : "ENGINE_OR_WORKER_DISABLED";
      if (!blocked && (settings.localMedia || settings.localMail)) {
        try {
          await verifySnapshotRead(mongoose.connection.getClient(), mongoose.connection.db, { requireReplicaPrimary: true });
        } catch {
          blocked = "TRANSACTION_PROBE_FAILED";
        }
      }
      const mailConfig = settings.notificationSmtp ?? settings.recovery?.smtp;
      const mailer = settings.localMail ? localMailOutbox(settings.localUploadDir) :
        mailConfig ? createMailer(mailConfig) : undefined;
      const app = createApp({
        settings,
        media: settings.localMedia ? localMediaStorage(settings.localUploadDir, settings.origins[0]) : cloudMedia(settings.cloudinary),
        mailer,
        isReady: () => !draining && mongoose.connection.readyState === 1
          && (!settings.engineEnabled || !blocked),
        engineReady: () => !blocked && !draining && mongoose.connection.readyState === 1,
        logger,
      });
      server = createServer(app);
      sockets = attachSockets(server, settings, logger);
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(settings.port, settings.listenHost, resolve);
      });
      if (!blocked) {
        stopWorker = startWorker(createProcessor({
          publisher: sockets.publish, mailer: settings.notificationsEnabled ? mailer : undefined,
          frontendOrigin: settings.origins[0], logger,
        }), logger);
      }
      logger.info({ event: "server_listening", port: settings.port, engine: blocked || "ready" });
    }
  } catch {
    logger.error({ event: "startup_failed" });
    await shutdown();
    process.exitCode = 1;
  }
}
