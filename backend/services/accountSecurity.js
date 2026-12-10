import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { User } from "../models/userSchema.js";
import ErrorHandler from "../middlewares/error.js";
import { ensureEmailAvailable } from "./accounts.js";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const sameCredential = (user) => ({
  _id: user._id,
  ...(user.credentialVersion === undefined ? { credentialVersion: { $exists: false } } :
    { credentialVersion: user.credentialVersion }),
});
const revoked = () => new ErrorHandler("Sign in again to continue.", 401);

async function reauthenticate(user, currentPassword) {
  const stored = await User.findOne(sameCredential(user)).select("+password");
  if (!stored?.password || !await stored.comparePassword(currentPassword)) {
    throw new ErrorHandler("The current password is incorrect.", 422, "INVALID_CURRENT_PASSWORD");
  }
}

async function rotateCredentials(user, changes = {}) {
  const updated = await User.findOneAndUpdate(sameCredential(user), {
    $set: changes,
    $inc: { credentialVersion: 1 },
    $unset: { recovery: "", emailChange: "" },
  }, { returnDocument: "after", runValidators: true }).select("+paymentMethods");
  if (!updated) throw revoked();
  return updated;
}

export async function changePassword(user, { currentPassword, password }) {
  await reauthenticate(user, currentPassword);
  await rotateCredentials(user, { password: await bcrypt.hash(password, 10) });
}

export async function replaceOtherSessions(user, { currentPassword }) {
  await reauthenticate(user, currentPassword);
  return rotateCredentials(user);
}

export async function updatePayout(user, input) {
  await reauthenticate(user, input.currentPassword);
  const { bankAccountNumber, bankAccountName, bankName, paypalEmail, easypaisaAccountNumber } = input;
  return rotateCredentials(user, { paymentMethods: {
    bankTransfer: { bankAccountNumber, bankAccountName, bankName },
    paypal: { paypalEmail },
    easypaisa: { easypaisaAccountNumber },
  } });
}

export async function prepareEmailChange(user, { email, currentPassword }, settings) {
  await reauthenticate(user, currentPassword);
  if (email === user.email?.toLowerCase()) return null;
  try {
    await ensureEmailAvailable(email);
  } catch (error) {
    if (error.status === 409) return null;
    throw error;
  }
  const token = randomBytes(32).toString("hex");
  const result = await User.updateOne(sameCredential(user), { $set: { emailChange: {
    email, digest: digest(token), expiresAt: new Date(Date.now() + settings.minutes * 60000),
  } } });
  if (!result.matchedCount) throw revoked();
  const link = new URL(settings.url);
  link.pathname = "/verify-email";
  link.hash = new URLSearchParams({ token }).toString();
  return { to: email, subject: "Verify your new StarkBid email",
    text: `Confirm your new email in the same StarkBid account: ${link.href}\n\nYou can ignore this message if you did not request the change.` };
}

export async function confirmEmailChange(user, token) {
  const pending = { ...sameCredential(user), "emailChange.digest": digest(token) };
  const unexpired = () => ({ ...pending, "emailChange.expiresAt": { $gt: new Date() } });
  const failure = () => new ErrorHandler("This verification link is invalid, expired, or unavailable.", 422);
  const record = await User.findOne(unexpired()).select("+emailChange");
  if (!record) throw failure();
  const email = record.emailChange.email;
  try {
    await ensureEmailAvailable(email);
    const updated = await User.findOneAndUpdate(unexpired(), {
      $set: { email, normalizedEmail: email },
      $inc: { credentialVersion: 1 },
      $unset: { recovery: "", emailChange: "" },
    }, { returnDocument: "after", runValidators: true }).select("+paymentMethods");
    if (!updated) throw failure();
    return updated;
  } catch (error) {
    if (error.code === 11000 || error.status === 409) throw failure();
    throw error;
  }
}
