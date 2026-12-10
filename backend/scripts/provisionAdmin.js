import mongoose from "mongoose";
import { createLogger } from "../app.js";
import { loadEnvironment, parseConfig } from "../configuration/env.js";
import { ensureEmailAvailable } from "../services/accounts.js";
import { connection } from "../database/connection.js";
import { User } from "../models/userSchema.js";
import { requests } from "../validators/requests.js";

const logger = createLogger();

try {
  if (process.argv.length !== 3 || process.argv[2] !== "--create-admin-from-stdin") {
    throw new Error("Explicit provisioning flag is required.");
  }
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 4096) throw new Error("Input too large.");
  }
  const account = requests.adminUser.parse(JSON.parse(input));
  loadEnvironment();
  await connection(parseConfig(process.env));
  await ensureEmailAvailable(account.email);
  await User.create({
    ...account,
    normalizedEmail: account.email,
    role: "Super Admin",
  });
  logger.info({ event: "admin_provisioned" });
} catch {
  logger.error({ event: "admin_provisioning_failed" });
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
