import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { User } from "../models/userSchema.js";
import ErrorHandler from "../middlewares/error.js";
import { findAccounts } from "./accounts.js";
import { sendRecoveryNotification } from "./notifications.js";

const digest = (token) => createHash("sha256").update(token).digest("hex");

export async function prepareRecovery(email, settings, now = new Date()) {
  const users = await findAccounts(email);
  if (users.length !== 1) return null;
  const [user] = users;
  const token = randomBytes(32).toString("hex");
  const version = user.credentialVersion === undefined ? { $exists: false } : user.credentialVersion;
  const changed = await User.updateOne({ _id: user._id, email: user.email, credentialVersion: version }, { $set: {
    recovery: { digest: digest(token), expiresAt: new Date(now.getTime() + settings.minutes * 60000) },
  } });
  if (!changed.matchedCount) return null;
  const link = new URL(settings.url);
  // The web client reads the fragment and posts the token in the request body.
  link.hash = new URLSearchParams({ token }).toString();
  return { email: user.email, resetUrl: link.href };
}

export function deliverRecovery(mailer, notification) {
  return sendRecoveryNotification(mailer, notification);
}

export async function completeRecovery({ token, password }) {
  const hashedPassword = await bcrypt.hash(password, 10);
  const result = await User.updateOne({
    "recovery.digest": digest(token),
    "recovery.expiresAt": { $gt: new Date() },
  }, {
    $set: { password: hashedPassword },
    $inc: { credentialVersion: 1 },
    $unset: { recovery: "", emailChange: "" },
  });
  if (!result.modifiedCount) throw new ErrorHandler("The recovery link is invalid or expired.", 422);
}
