import { randomBytes } from "node:crypto";
import { loadEnvironment } from "../configuration/env.js";

loadEnvironment();
const engine = process.argv.includes("--engine");
if (process.argv.slice(2).some((argument) => argument !== "--engine")) throw new Error("Usage: npm run dev:local -- [--engine]");
const target = "mongodb://localhost:27018/starkbid_local?replicaSet=rs0";
Object.assign(process.env, {
  NODE_ENV: "development",
  MONGO_URI: target,
  MONGO_DB_NAME: "starkbid_local",
  FRONTEND_URL: "http://localhost:5173",
  JWT_SECRET_KEY: process.env.JWT_SECRET_KEY || randomBytes(48).toString("base64url"),
  MEDIA_MODE: "local-storage",
  MAIL_MODE: "local-outbox",
  ENGINE_ENABLED: String(engine), WORKER_ENABLED: String(engine),
  RECOVERY_ENABLED: "true", NOTIFICATION_EMAIL_ENABLED: "true",
  RECOVERY_URL: "http://localhost:5173/account/reset",
});
await import("../server.js");
