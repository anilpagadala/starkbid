import { catchAsyncErrors } from "../middlewares/catchAsyncErrors.js";
import ErrorHandler from "../middlewares/error.js";
import { saveWithMedia } from "../integrations/media.js";
import { ownUser } from "../presenters/publicData.js";
import { cookieName, createSession, revokeSession } from "../services/sessions.js";
import { User } from "../models/userSchema.js";
import { authenticate, changeProfileImage, ensureEmailAvailable, leaderboard, profile, registerAccount, updateProfile } from "../services/accounts.js";
import { completeRecovery, deliverRecovery, prepareRecovery } from "../services/recovery.js";
import { changePassword, confirmEmailChange, prepareEmailChange, replaceOtherSessions, updatePayout } from "../services/accountSecurity.js";
import { ok } from "../http/responses.js";

async function respondWithSession(req, res, user, message, status) {
  const settings = req.app.locals.settings;
  const token = await createSession(user, settings);
  res.cookie(cookieName, token, { ...settings.cookie, maxAge: settings.cookieSeconds * 1000 });
  return ok(res, { message, user: ownUser(user), sessionExpiresAt: new Date(Date.now() + settings.cookieSeconds * 1000) }, status);
}

export const register = catchAsyncErrors(async (req, res) => {
  await ensureEmailAvailable(req.body.email);
  const user = req.imageBuffer ? await saveWithMedia(req, "MERN_AUCTION_PLATFORM_USERS", (image) => registerAccount(req.body, image)) :
    await registerAccount(req.body);
  await respondWithSession(req, res, user, "User registered.", 201);
});

export const login = catchAsyncErrors(async (req, res) => {
  const { email, password } = req.body;
  const user = await authenticate(email, password);
  await respondWithSession(req, res, user, "Login successful.", 200);
});

export const getProfile = catchAsyncErrors(async (req, res) => {
  ok(res, { user: await profile(req.user), sessionExpiresAt: req.sessionExpiresAt });
});
export const patchProfile = catchAsyncErrors(async (req, res) => {
  ok(res, { user: await updateProfile(req.user, req.body) });
});

export const logout = catchAsyncErrors(async (req, res) => {
  await revokeSession(req.sessionId);
  res.clearCookie(cookieName, req.app.locals.settings.cookie);
  ok(res, { message: "Logged out." });
});

export const fetchLeaderboard = catchAsyncErrors(async (req, res) => {
  ok(res, { leaderboard: await leaderboard() });
});

export function requestRecovery(req, res, next) {
  const { settings, mailer, logger } = req.app.locals;
  if (!settings.recovery || !mailer) {
    return next(new ErrorHandler("Password recovery is unavailable.", 503, "RECOVERY_UNAVAILABLE"));
  }
  // Keep account-dependent database and SMTP work out of the response timing.
  ok(res, { message: "If the account can be recovered, a link will be sent." }, 202);
  void prepareRecovery(req.body.email, settings.recovery)
    .then((notification) => notification && deliverRecovery(mailer, notification))
    .catch(() => logger.warn({ requestId: req.id, event: "recovery_delivery_failed" }));
}

export const resetPassword = catchAsyncErrors(async (req, res, next) => {
  if (!req.app.locals.settings.recovery) {
    return next(new ErrorHandler("Password recovery is unavailable.", 503, "RECOVERY_UNAVAILABLE"));
  }
  await completeRecovery(req.body);
  res.clearCookie(cookieName, req.app.locals.settings.cookie);
  ok(res, { message: "Password reset. Sign in to continue." });
});

export const changeOwnPassword = catchAsyncErrors(async (req, res) => {
  await changePassword(req.user, req.body);
  res.clearCookie(cookieName, req.app.locals.settings.cookie);
  ok(res, { message: "Password changed. Sign in again." });
});

export const revokeOtherSessions = catchAsyncErrors(async (req, res) => {
  const user = await replaceOtherSessions(req.user, req.body);
  await respondWithSession(req, res, user, "Other sessions have been signed out.", 200);
});

export const patchPayout = catchAsyncErrors(async (req, res) => {
  const user = await updatePayout(req.user, req.body);
  await respondWithSession(req, res, user, "Payout details updated. Other sessions have been signed out.", 200);
});

export const requestEmailChange = catchAsyncErrors(async (req, res) => {
  const { settings, mailer, logger } = req.app.locals;
  if (!settings.recovery || !mailer) throw new ErrorHandler("Email verification is unavailable.", 503);
  const notification = await prepareEmailChange(req.user, req.body, settings.recovery);
  ok(res, { message: "If the address can be used, a verification link will be sent." }, 202);
  if (notification) void mailer.send(notification).catch(() => logger.warn({ requestId: req.id, event: "email_verification_delivery_failed" }));
});

export const verifyEmailChange = catchAsyncErrors(async (req, res) => {
  if (!req.app.locals.settings.recovery) throw new ErrorHandler("Email verification is unavailable.", 503);
  const user = await confirmEmailChange(req.user, req.body.token);
  await respondWithSession(req, res, user, "Email verified and updated.", 200);
});

export const patchProfileImage = catchAsyncErrors(async (req, res) => {
  const user = await saveWithMedia(req, "MERN_AUCTION_PLATFORM_USERS", (image) => changeProfileImage(req.user, image), false,
    (publicId) => User.exists({ "profileImage.public_id": publicId }));
  ok(res, { message: "Profile image updated.", user });
});

export const deleteProfileImage = catchAsyncErrors(async (req, res) => {
  const user = await changeProfileImage(req.user);
  ok(res, { message: "Profile image removed.", user });
});
